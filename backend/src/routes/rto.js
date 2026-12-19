const { randomUUID } = require('node:crypto');
const express = require('express');
const pool = require('../db/db.cjs');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
const staff = new Set(['owner', 'office']);
const TEST_FIELDS = 'id, enrollment_id, learner_id, instructor_id, vehicle_id, starts_at, ends_at, status, result';
const RULE_ERRORS = {
  'outside LL window': [422, 'LL_WINDOW'],
  'use practice vehicle': [422, 'PRACTICE_VEHICLE'],
  'already passed': [409, 'ALREADY_PASSED'],
  'invalid retest': [409, 'INVALID_RETEST'],
  'invalid vehicle': [422, 'VEHICLE_UNAVAILABLE'],
  'vehicle unavailable': [422, 'VEHICLE_UNAVAILABLE'],
  'instructor not available': [422, 'INSTRUCTOR_UNAVAILABLE'],
  'outside school hours': [422, 'OUTSIDE_HOURS'],
};

function fail(status, code, message) {
  throw Object.assign(new Error(message), { rtoStatus: status, code });
}

function handleError(res, error) {
  const mapped = error.code === 'P0001' && RULE_ERRORS[error.message];
  if (mapped) return res.status(mapped[0]).json({ error: { code: mapped[1], message: error.message } });
  if (error.rtoStatus) return res.status(error.rtoStatus).json({ error: { code: error.code, message: error.message } });
  if (error.code === '23P01') {
    return res.status(409).json({ error: { code: 'SLOT_CONFLICT', message: 'The selected slot is already booked' } });
  }
  if (error.code === '23505' && error.constraint === 'one_test') {
    return res.status(409).json({ error: { code: 'TEST_ALREADY_BOOKED', message: 'An RTO test is already booked' } });
  }
  if (['23503', 'P0002'].includes(error.code)) {
    return res.status(422).json({ error: { code: 'INVALID_REFERENCE', message: 'Unknown instructor or vehicle' } });
  }
  console.error('RTO request failed:', error.code || 'RTO_ERROR');
  return res.status(500).json({ error: { code: 'RTO_ERROR', message: 'RTO request failed' } });
}

function id(value) {
  return (typeof value === 'number' || typeof value === 'string') &&
    /^[1-9]\d*$/.test(value) && Number(value) <= 2147483647;
}

function timestamp(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)) return false;
  const date = new Date(value.slice(0, 10));
  return !value.startsWith('0000') && Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value.slice(0, 10) && Number.isFinite(Date.parse(value));
}

function requireStaff(req, res, next) {
  if (!staff.has(req.user.role)) return handleError(res, { rtoStatus: 403, code: 'FORBIDDEN', message: 'Office or owner access required' });
  return next();
}

async function transaction(req, res, work) {
  const client = await pool.connect();
  let releaseError;
  try {
    const requestId = req.get('X-Request-Id') || randomUUID();
    res.setHeader('X-Request-Id', requestId);
    await client.query('BEGIN');
    await client.query("SELECT set_config('fg.actor', $1, true), set_config('fg.request', $2, true)",
      [String(req.user.id), requestId]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) { releaseError = rollbackError; }
    throw error;
  } finally {
    client.release(releaseError);
  }
}

async function lockCase(client, enrollmentId) {
  const { rows: [enrollment] } = await client.query(`
    SELECT e.id, e.learner_id, e.status, c.rto_support, c.extra_price
    FROM public.enrollments e JOIN public.courses c ON c.id=e.course_id
    WHERE e.id=$1 FOR UPDATE OF e`, [enrollmentId]);
  if (!enrollment || !enrollment.rto_support) fail(404, 'NOT_FOUND', 'Licence enrollment not found');
  const { rows: [licence] } = await client.query(
    'SELECT id,stage FROM public.licence_cases WHERE enrollment_id=$1 FOR UPDATE', [enrollmentId]);
  if (!licence) fail(404, 'NOT_FOUND', 'Licence case not found');
  return { enrollment, licence };
}

async function getStage(client, enrollmentId) {
  const { rows: [row] } = await client.query('SELECT stage FROM public.licence_cases WHERE enrollment_id=$1', [enrollmentId]);
  return row.stage;
}

router.get('/tests', requireAuth, async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const enrollmentId = req.query.enrollment_id;
    const { role, id: userId } = req.user;
    if (!id(enrollmentId)) fail(400, 'INVALID_INPUT', 'Provide enrollment_id');
    if (!staff.has(role) && !['learner', 'parent'].includes(role)) fail(403, 'FORBIDDEN', 'RTO access denied');

    const { rows: [data] } = await pool.query(`
      SELECT t.enrollment_id, t.stage, t.eligible_on::text, t.expires_on::text,
             COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                 'id', s.id, 'instructor_id', s.instructor_id, 'vehicle_id', s.vehicle_id,
                 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'status', s.status,
                 'result', s.result, 'attempt_no', a.attempt_no
               ) ORDER BY s.starts_at DESC,s.id DESC)
               FROM public.slots s LEFT JOIN public.rto_attempts a ON a.slot_id=s.id
               WHERE s.enrollment_id=t.enrollment_id AND s.kind='rto'
             ), '[]'::jsonb) AS tests,
             (
               SELECT jsonb_build_object('offered_course_id', r.offered_course_id,
                 'offered_course_name', c.name, 'submitted', r.submitted_at IS NOT NULL)
               FROM public.reviews r LEFT JOIN public.courses c ON c.id=r.offered_course_id
               WHERE r.enrollment_id=t.enrollment_id
             ) AS review
      FROM public.licence_tracker t JOIN public.learners l ON l.id=t.learner_id
      WHERE t.enrollment_id=$1 AND (
        $2::text IN ('owner','office') OR ($2='learner' AND l.user_id=$3) OR
        ($2='parent' AND EXISTS (SELECT 1 FROM public.guardians g WHERE g.learner_id=l.id AND g.user_id=$3))
      )`, [enrollmentId, role, userId]);
    if (!data) {
      if (!staff.has(role)) fail(403, 'FORBIDDEN', 'RTO access denied');
      fail(404, 'NOT_FOUND', 'Licence case not found');
    }
    return res.json({ data });
  } catch (error) { return handleError(res, error); }
});

router.post('/tests', requireAuth, requireStaff, async (req, res) => {
  try {
    const { enrollment_id: enrollmentId, instructor_id: instructorId = null,
      vehicle_id: vehicleId, starts_at: start, ends_at: end } = req.body || {};
    if (!id(enrollmentId) || !id(vehicleId) || (instructorId !== null && !id(instructorId)) ||
        !timestamp(start) || !timestamp(end) || Date.parse(end) <= Date.parse(start)) {
      fail(400, 'INVALID_INPUT', 'Provide enrollment, vehicle and a valid start and end with timezone offsets');
    }
    const data = await transaction(req, res, async client => {
      const { enrollment, licence } = await lockCase(client, enrollmentId);
      if (licence.stage === 'test_booked') fail(409, 'TEST_ALREADY_BOOKED', 'An RTO test is already booked');
      if (['passed', 'dl_issued'].includes(licence.stage)) fail(409, 'ALREADY_PASSED', 'The learner has already passed');
      if (!['ll_issued', 'failed'].includes(licence.stage) || !['active', 'completed'].includes(enrollment.status)) {
        fail(409, 'TEST_UNAVAILABLE', 'This licence case cannot book a test yet');
      }
      if (Date.parse(start) <= Date.now()) fail(422, 'PAST_BOOKING', 'The test must start in the future');
      const { rows: [balance] } = await client.query(`
        SELECT COALESCE(sum(outstanding),0)::text AS outstanding,
               (min(due_on) FILTER (WHERE outstanding>0))::text AS due_on,
               COALESCE(sum(outstanding),0)>0 AS payment_warning
        FROM public.bills WHERE enrollment_id=$1`, [enrollmentId]);
      const { rows: [test] } = await client.query(`
        INSERT INTO public.slots (kind, learner_id, enrollment_id, instructor_id, vehicle_id, starts_at, ends_at, pickup_type)
        VALUES ('rto',$1,$2,$3,$4,$5,$6,'school') RETURNING ${TEST_FIELDS}`,
      [enrollment.learner_id, enrollmentId, instructorId, vehicleId, start, end]);
      return { test, stage: await getStage(client, enrollmentId), ...balance };
    });
    return res.status(201).json({ data });
  } catch (error) { return handleError(res, error); }
});

router.post('/tests/:id/result', requireAuth, requireStaff, async (req, res) => {
  try {
    const { result } = req.body || {};
    if (!id(req.params.id) || !['pass', 'fail'].includes(result)) {
      fail(400, 'INVALID_INPUT', 'Provide a test ID and a result of pass or fail');
    }
    const data = await transaction(req, res, async client => {
      const { rows: [reference] } = await client.query(
        "SELECT enrollment_id FROM public.slots WHERE id=$1 AND kind='rto'", [req.params.id]);
      if (!reference) fail(404, 'NOT_FOUND', 'RTO test not found');
      const { enrollment } = await lockCase(client, reference.enrollment_id);
      const { rows: [test] } = await client.query(`
        UPDATE public.slots SET status='completed', result=$2
        WHERE id=$1 AND kind='rto' AND status='booked' AND ends_at<=clock_timestamp()
        RETURNING ${TEST_FIELDS}`, [req.params.id, result]);
      if (!test) fail(409, 'RESULT_UNAVAILABLE', 'Only a booked test that has ended can receive a result');

      let review = null;
      if (result === 'pass') {
        const { rows: [offer] } = await client.query(`
          INSERT INTO public.reviews (enrollment_id, offered_course_id)
          VALUES ($1, (
            SELECT c.id FROM public.courses c WHERE c.active AND c.vehicle_type='car' AND c.included=0
            ORDER BY c.id LIMIT 1
          )) RETURNING enrollment_id, offered_course_id`, [enrollment.id]);
        review = offer;
      }
      const { rows: [attempt] } = await client.query(
        'SELECT attempt_no::int FROM public.rto_attempts WHERE slot_id=$1', [test.id]);
      return {
        test, attempt_no: attempt.attempt_no, stage: await getStage(client, enrollment.id),
        extra_lesson_eligible: result === 'fail' && enrollment.extra_price !== null,
        extra_price: result === 'fail' ? enrollment.extra_price : null, review,
      };
    });
    return res.json({ data });
  } catch (error) { return handleError(res, error); }
});

router.post('/reviews', requireAuth, async (req, res) => {
  try {
    if (req.user.role !== 'learner') fail(403, 'FORBIDDEN', 'Learner access required');
    const { enrollment_id: enrollmentId, stars, feedback = null } = req.body || {};
    if (!id(enrollmentId) || !Number.isInteger(stars) || stars < 1 || stars > 5 ||
        (feedback !== null && (typeof feedback !== 'string' || feedback.length > 2000))) {
      fail(400, 'INVALID_INPUT', 'Provide enrollment ID, 1–5 stars and optional feedback');
    }
    const data = await transaction(req, res, async client => {
      const { rows: [enrollment] } = await client.query(`
        SELECT e.id FROM public.enrollments e JOIN public.learners l ON l.id=e.learner_id
        WHERE e.id=$1 AND l.user_id=$2`, [enrollmentId, req.user.id]);
      if (!enrollment) fail(403, 'FORBIDDEN', 'Review access denied');
      const { rows: [review] } = await client.query(`
        UPDATE public.reviews SET stars=$2, feedback=$3, submitted_at=clock_timestamp()
        WHERE enrollment_id=$1 AND submitted_at IS NULL
        RETURNING enrollment_id, offered_course_id, stars, feedback, submitted_at`,
      [enrollmentId, stars, feedback?.trim() || null]);
      if (!review) fail(409, 'REVIEW_UNAVAILABLE', 'No pending review invitation');
      return review;
    });
    return res.status(201).json({ data });
  } catch (error) { return handleError(res, error); }
});

module.exports = router;
