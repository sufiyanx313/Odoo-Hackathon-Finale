const { randomUUID } = require('node:crypto');
const express = require('express');
const pool = require('../db/db.cjs');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();

function ownerOnly(req, res, next) {
  if (req.user.role === 'owner') return next();
  return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Owner access required' } });
}

function validId(id) {
  return ['string', 'number'].includes(typeof id) && /^[1-9]\d*$/.test(id) && Number(id) <= 2147483647;
}

function fail(status, code, message, details = {}) {
  throw Object.assign(new Error(message), { status, payrollCode: code, details });
}

router.get('/payroll/dues', requireAuth, ownerOnly, async (req, res) => {
  const { instructor_id: id } = req.query;
  if (id !== undefined && !validId(id)) fail(400, 'INVALID_INPUT', 'Provide a valid instructor_id');
  res.set('Cache-Control', 'private, no-store');
  const { rows } = await pool.query(`
    SELECT d.slot_id,d.instructor_id,u.full_name AS instructor_name,d.starts_at,
           s.ends_at,s.kind,d.taught_minutes,d.pay_rate,d.payable
    FROM public.instructor_dues d
    JOIN public.slots s ON s.id=d.slot_id
    JOIN public.instructors i ON i.id=d.instructor_id
    JOIN public.users u ON u.id=i.user_id
    WHERE d.paid_at IS NULL AND ($1::int IS NULL OR d.instructor_id=$1)
    ORDER BY d.starts_at,d.slot_id`, [id ?? null]);
  return res.json({ data: rows });
});

async function recordBatch(client, slotIds, reference, actor) {
  // Serialize submissions of the same reference, even with different slot IDs.
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('firstgear-payout:' || $1, 0))", [reference]);
  await client.query('SELECT id FROM public.slots WHERE id=ANY($1::int[]) ORDER BY id FOR UPDATE', [slotIds]);
  const { rows: dues } = await client.query(
    'SELECT slot_id,paid_at FROM public.instructor_dues WHERE slot_id=ANY($1::int[]) ORDER BY slot_id', [slotIds]);
  const paid = dues.filter(due => due.paid_at !== null).map(due => due.slot_id);
  if (paid.length) {
    fail(409, 'PAYOUT_ALREADY_RECORDED', 'One or more selected slots have already been paid', { slot_ids: paid });
  }
  const eligible = new Set(dues.map(due => due.slot_id));
  const invalid = slotIds.filter(id => !eligible.has(id));
  if (invalid.length) {
    fail(422, 'SLOT_NOT_PAYABLE', 'One or more selected slots are not completed teaching sessions', { slot_ids: invalid });
  }

  const { rowCount: used } = await client.query(
    'SELECT 1 FROM public.instructor_payouts WHERE payment_ref=$1 LIMIT 1', [reference]);
  if (used) fail(409, 'PAYOUT_REFERENCE_USED', 'This payment reference already identifies another batch');

  const { rows: [batch] } = await client.query(`
    WITH recorded AS (
      INSERT INTO public.instructor_payouts(slot_id,amount,payment_ref,paid_by)
      SELECT slot_id,payable,$2,$3 FROM public.instructor_dues
      WHERE slot_id=ANY($1::int[]) ORDER BY slot_id
      RETURNING slot_id,amount,paid_at,payment_ref,paid_by
    )
    SELECT sum(p.amount)::text AS total,
           json_agg(json_build_object(
             'slot_id',p.slot_id,'instructor_id',s.instructor_id,'amount',p.amount::text,
             'paid_at',p.paid_at,'paid_by',p.paid_by
           ) ORDER BY p.slot_id) AS payouts
    FROM recorded p JOIN public.slots s ON s.id=p.slot_id`, [slotIds, reference, actor]);
  return { payment_ref: reference, ...batch };
}

router.post('/payroll/payouts', requireAuth, ownerOnly, async (req, res) => {
  const { slot_ids: submitted, payment_ref: rawReference } = req.body || {};
  const reference = typeof rawReference === 'string' ? rawReference.trim() : '';
  if (!Array.isArray(submitted) || !submitted.length || !submitted.every(validId) ||
      !reference || reference.length > 120 || /[\x00-\x1f\x7f]/.test(reference)) {
    fail(400, 'INVALID_INPUT', 'Provide slot_ids and a payment_ref');
  }
  const slotIds = submitted.map(Number);
  if (new Set(slotIds).size !== slotIds.length) {
    fail(400, 'DUPLICATE_SLOT', 'Use each slot ID once');
  }

  const requestId = req.get('X-Request-Id') || randomUUID();
  res.set('X-Request-Id', requestId);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('fg.actor',$1,true),set_config('fg.request',$2,true)",
      [String(req.user.id), requestId]);
    const data = await recordBatch(client, slotIds, reference, req.user.id);
    await client.query('COMMIT');
    return res.status(201).json({ data });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.payrollCode) {
    return res.status(error.status).json({ error: { code: error.payrollCode, message: error.message, ...error.details } });
  }
  if (error.code === '23505' && error.constraint === 'instructor_payouts_pkey') {
    return res.status(409).json({ error: { code: 'PAYOUT_ALREADY_RECORDED', message: 'A selected slot has already been paid' } });
  }
  console.error('Payroll request failed:', error.code || error.name);
  return res.status(500).json({ error: { code: 'PAYROLL_ERROR', message: 'Unable to process payroll' } });
});

module.exports = router;
