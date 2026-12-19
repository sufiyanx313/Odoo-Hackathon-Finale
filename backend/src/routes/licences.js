const { randomUUID } = require('node:crypto');
const express = require('express');
const pool = require('../db/db.cjs');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
const staff = new Set(['owner', 'office']);
const stages = new Set(['documents', 'll_applied', 'll_test', 'll_issued', 'test_booked', 'failed', 'passed', 'dl_issued']);

// RTO booking and results own test_booked, failed and passed.
const stageUpdates = {
  ll_applied: { from: 'documents', fields: ['application_ref'] },
  ll_test: { from: 'll_applied', fields: ['ll_test_at'] },
  ll_issued: { from: 'll_test', fields: ['ll_number', 'll_issued'] },
  dl_issued: { from: 'passed', fields: ['dl_number'] },
};

const BOARD_QUERY = `
SELECT t.id, t.enrollment_id, t.learner_id, l.full_name AS learner_name,
       t.stage, t.application_ref, t.ll_number, t.ll_test_at, t.ll_issued::text,
       t.eligible_on::text, t.expires_on::text, t.days_left, t.next_test, t.dl_number,
       CASE
         WHEN t.stage IN ('passed', 'dl_issued') OR t.expires_on IS NULL THEN NULL
         WHEN t.days_left <= 0 THEN 'expired'
         WHEN t.days_left <= 30 THEN 'expiring_soon'
         ELSE NULL
       END AS expiry_status,
       COALESCE(t.stage IN ('ll_issued', 'failed') AND t.days_left > 0
         AND t.eligible_on <= (now() AT TIME ZONE 'Asia/Kolkata')::date, false) AS eligible_for_rto
FROM public.licence_tracker t
JOIN public.learners l ON l.id=t.learner_id`;

function reply(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

function licenceError(status, code, message) {
  return Object.assign(new Error(message), { licenceStatus: status, code });
}

function handleError(res, error) {
  if (error.licenceStatus) return reply(res, error.licenceStatus, error.code, error.message);
  console.error('Licence tracking failed:', error.code || 'LICENCE_ERROR');
  return reply(res, 500, 'LICENCE_ERROR', 'Licence tracking request failed');
}

function requireStaff(req, res, next) {
  if (!staff.has(req.user.role)) return reply(res, 403, 'FORBIDDEN', 'Office or owner access required');
  res.setHeader('Cache-Control', 'private, no-store');
  return next();
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function readUpdate(body) {
  const { stage } = body || {};
  const rule = Object.hasOwn(stageUpdates, stage) && stageUpdates[stage];
  if (!rule) throw licenceError(400, 'INVALID_STAGE', 'Choose ll_applied, ll_test, ll_issued or dl_issued');
  for (const key of Object.keys(body)) {
    if (key !== 'stage' && !rule.fields.includes(key)) {
      throw licenceError(400, 'INVALID_INPUT', 'Only fields for the selected stage are accepted');
    }
  }
  const values = rule.fields.map(field => {
    if (typeof body[field] !== 'string' || !body[field].trim() || body[field].length > 100) {
      throw licenceError(400, 'INVALID_INPUT', 'Missing or invalid ' + field);
    }
    return body[field].trim();
  });
  if (stage === 'll_issued' && !validDate(values[1])) {
    throw licenceError(400, 'INVALID_DATE', 'Provide ll_issued as YYYY-MM-DD');
  }
  if (stage === 'll_test' && (!validDate(values[0].slice(0, 10)) ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(values[0]) ||
      !Number.isFinite(Date.parse(values[0])))) {
    throw licenceError(400, 'INVALID_DATE', 'Provide ll_test_at with an explicit timezone offset');
  }
  return { stage, rule, values };
}

router.get('/licence-cases', requireAuth, requireStaff, async (req, res) => {
  const { stage } = req.query;
  if (stage !== undefined && !stages.has(stage)) return reply(res, 400, 'INVALID_STAGE', 'Unknown licence stage');
  try {
    const { rows } = await pool.query(BOARD_QUERY +
      ' WHERE ($1::text IS NULL OR t.stage=$1) ORDER BY t.stage, t.expires_on NULLS LAST, t.id', [stage ?? null]);
    return res.json({ data: rows });
  } catch (error) {
    return handleError(res, error);
  }
});

router.get('/licence-cases/alerts', requireAuth, requireStaff, async (req, res) => {
  try {
    const { rows } = await pool.query(BOARD_QUERY + `
      JOIN public.due_tasks d ON d.ref=t.id AND d.task='LL expiry'
      WHERE d.due_on IS NOT NULL AND t.days_left<=30
      ORDER BY t.days_left, t.id`);
    return res.json({ data: rows });
  } catch (error) {
    return handleError(res, error);
  }
});

router.patch('/licence-cases/:id', requireAuth, requireStaff, async (req, res) => {
  const id = req.params.id;
  if (!/^[1-9]\d*$/.test(id) || Number(id) > 2147483647) {
    return reply(res, 400, 'INVALID_INPUT', 'Provide a valid licence case ID');
  }

  let client;
  try {
    const { stage, rule, values } = readUpdate(req.body);
    client = await pool.connect();
    await client.query('BEGIN');
    const { rows: [existing] } = await client.query(`
      SELECT stage, (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS today
      FROM public.licence_cases WHERE id=$1 FOR UPDATE`, [id]);
    if (!existing) throw licenceError(404, 'NOT_FOUND', 'Licence case not found');
    if (existing.stage !== rule.from && existing.stage !== stage) {
      throw licenceError(409, 'INVALID_TRANSITION', 'Cannot move from ' + existing.stage + ' to ' + stage);
    }
    if (stage === 'll_issued' && values[1] > existing.today) {
      throw licenceError(422, 'FUTURE_LICENCE_DATE', 'Learner licence issue date cannot be in the future');
    }

    const requestId = req.get('X-Request-Id') || randomUUID();
    res.setHeader('X-Request-Id', requestId);
    await client.query("SELECT set_config('fg.actor', $1, true), set_config('fg.request', $2, true)",
      [String(req.user.id), requestId]);
    const assignments = rule.fields.map((field, index) => field + '=$' + (index + 3)).join(', ');
    await client.query('UPDATE public.licence_cases SET stage=$2, ' + assignments + ' WHERE id=$1',
      [id, stage, ...values]);
    const { rows: [updated] } = await client.query(BOARD_QUERY + ' WHERE t.id=$1', [id]);
    await client.query('COMMIT');
    return res.json({ data: updated });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        client.release(rollbackError);
        client = null;
      }
    }
    return handleError(res, error);
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
