const { createHash, createHmac, randomUUID } = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../db/db.cjs');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
const AUDIENCE = 'firstgear:practice-quiz';
const ATTEMPT_SCOPE = 'practice_quiz';

function quizError(status, code, message) {
  return Object.assign(new Error(message), { quizStatus: status, code });
}

function replyError(res, error) {
  if (error.quizStatus) {
    return res.status(error.quizStatus).json({ error: { code: error.code, message: error.message } });
  }
  console.error('Practice quiz failed:', error.code || 'QUIZ_ERROR');
  return res.status(500).json({ error: { code: 'QUIZ_ERROR', message: 'Practice quiz request failed' } });
}

function learnerOnly(req, res, next) {
  if (req.user.role !== 'learner') {
    return replyError(res, quizError(403, 'FORBIDDEN', 'Learner access required'));
  }
  res.setHeader('Cache-Control', 'private, no-store');
  return next();
}

function quizSigningKey() {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is unavailable');
  return createHmac('sha256', process.env.JWT_SECRET).update(AUDIENCE).digest();
}

function integerSetting(name, fallback) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 100) throw new Error('Invalid ' + name);
  return value;
}

async function findLearner(client, userId, lock = false) {
  const { rows: [learner] } = await client.query(
    'SELECT id FROM public.learners WHERE user_id=$1' + (lock ? ' FOR UPDATE' : ''), [userId]);
  if (!learner) throw quizError(403, 'LEARNER_REQUIRED', 'Your account is not linked to a learner');
  return learner;
}

router.get('/quizzes/next', requireAuth, learnerOnly, async (req, res) => {
  try {
    const learner = await findLearner(pool, req.user.id);
    const { rows: questions } = await pool.query(`
      SELECT id, topic, prompt, image_key, options
      FROM public.questions WHERE jsonb_array_length(options)>=2
      ORDER BY random() LIMIT $1`, [integerSetting('QUIZ_QUESTION_COUNT', 10)]);
    if (!questions.length) {
      throw quizError(404, 'NO_QUESTIONS', 'No practice questions are available yet');
    }

    const threshold = integerSetting('QUIZ_PASS_THRESHOLD', 80);
    const quizToken = jwt.sign({
      learner_id: learner.id, actor_id: req.user.id, question_ids: questions.map(row => row.id), threshold,
    }, quizSigningKey(), { algorithm: 'HS256', audience: AUDIENCE, expiresIn: '30m', jwtid: randomUUID() });

    return res.json({ data: { quiz_token: quizToken, questions, threshold } });
  } catch (error) {
    return replyError(res, error);
  }
});

function readQuiz(token, actorId) {
  const key = quizSigningKey();
  let ticket;
  try {
    ticket = jwt.verify(token, key, { algorithms: ['HS256'], audience: AUDIENCE });
  } catch {
    throw quizError(400, 'INVALID_QUIZ_TOKEN', 'Start a new practice quiz');
  }
  if (ticket.actor_id !== actorId) throw quizError(403, 'FORBIDDEN', 'Quiz belongs to another learner');
  return ticket;
}

function validateAnswers(answers, questionIds) {
  if (!Array.isArray(answers) || answers.length !== questionIds.length) {
    throw quizError(400, 'INCOMPLETE_QUIZ', 'Answer every question exactly once');
  }
  const expected = new Set(questionIds);
  const selections = answers.map(answer => {
    if (!answer || !expected.delete(answer.question_id) ||
        !Number.isInteger(answer.selected_index) || answer.selected_index < 0 ||
        answer.selected_index > 2147483647) {
      throw quizError(400, 'INVALID_ANSWER', 'Use each issued question once and select a valid option');
    }
    return { question_id: answer.question_id, selected_index: answer.selected_index };
  });
  return selections.sort((first, second) => first.question_id - second.question_id);
}

router.post('/attempts', requireAuth, learnerOnly, async (req, res) => {
  let client;
  try {
    const { quiz_token: token, answers } = req.body || {};
    const ticket = readQuiz(token, req.user.id);
    const selections = validateAnswers(answers, ticket.question_ids);
    const digest = createHash('sha256').update(JSON.stringify(selections)).digest('hex');

    client = await pool.connect();
    await client.query('BEGIN');
    const learner = await findLearner(client, req.user.id, true);
    if (ticket.learner_id !== learner.id) throw quizError(403, 'FORBIDDEN', 'Quiz belongs to another learner');

    const receiptKey = [req.user.id, ATTEMPT_SCOPE, ticket.jti];
    const { rows: [receipt] } = await client.query(`
      SELECT input_digest, result FROM public.operation_results
      WHERE actor_id=$1 AND scope=$2 AND request_key=$3`, receiptKey);
    if (receipt) {
      if (receipt.input_digest !== digest) {
        throw quizError(409, 'QUIZ_ALREADY_SUBMITTED', 'Start a new quiz to submit different answers');
      }
      await client.query('COMMIT');
      return res.json({ data: receipt.result });
    }

    const requestId = req.get('X-Request-Id') || randomUUID();
    res.setHeader('X-Request-Id', requestId);
    await client.query("SELECT set_config('fg.actor', $1, true), set_config('fg.request', $2, true)",
      [String(req.user.id), requestId]);
    const { rows: [attempt] } = await client.query(`
      INSERT INTO public.attempts (learner_id, threshold, taken_at)
      VALUES ($1, $2, clock_timestamp()) RETURNING id`, [learner.id, ticket.threshold]);

    const inserted = await client.query(`
      INSERT INTO public.answers (attempt_id, question_id, selected_index)
      SELECT $1, a.question_id, a.selected_index
      FROM jsonb_to_recordset($2::jsonb) AS a(question_id int, selected_index int)
      JOIN public.questions q ON q.id=a.question_id
      WHERE a.selected_index < jsonb_array_length(q.options)`, [attempt.id, JSON.stringify(selections)]);
    if (inserted.rowCount !== selections.length) {
      throw quizError(422, 'INVALID_OPTION', 'A selected option is no longer available or is out of range');
    }

    const { rows: [result] } = await client.query(`
      SELECT id AS attempt_id, learner_id, taken_at, threshold, correct::int, total::int, ready
      FROM public.quiz_scores WHERE id=$1`, [attempt.id]);
    await client.query(`
      INSERT INTO public.operation_results (actor_id,scope,request_key,input_digest,result)
      VALUES ($1,$2,$3,$4,$5)`, [...receiptKey, digest, JSON.stringify(result)]);
    await client.query('COMMIT');
    return res.status(201).json({ data: result });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        client.release(rollbackError);
        client = null;
      }
    }
    return replyError(res, error);
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
