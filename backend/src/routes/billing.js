const { randomUUID } = require('node:crypto');
const express = require('express');
const pool = require('../db/db.cjs');
const requireAuth = require('../middleware/requireAuth');
const { createInvoice, addSchoolCharge } = require('../db/invoices.cjs');

const router = express.Router();
const staff = new Set(['office', 'owner']);
const methods = new Set(['cash', 'card', 'upi']);
const PAYMENT_SCOPE = 'invoice-payment';

function validId(value) {
  return ['string', 'number'].includes(typeof value) &&
    /^[1-9]\d*$/.test(value) && Number(value) <= 2147483647;
}

function failure(status, code, message) {
  throw Object.assign(new Error(message), { status, billingCode: code });
}

function staffOnly(req, res, next) {
  if (!staff.has(req.user.role)) {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Office or owner access required' } });
  }
  return next();
}

async function transaction(req, res, work) {
  const requestId = req.get('X-Request-Id') || randomUUID();
  res.set('X-Request-Id', requestId);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('fg.actor',$1,true), set_config('fg.request',$2,true)",
      [String(req.user.id), requestId]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function readBill(client, id) {
  const { rows: [bill] } = await client.query('SELECT * FROM public.bills WHERE id=$1', [id]);
  return bill;
}

router.get('/invoices/:id', requireAuth, async (req, res) => {
  if (!validId(req.params.id)) failure(400, 'INVALID_INPUT', 'Provide a valid invoice ID');
  const { role, id: actorId } = req.user;
  if (!staff.has(role) && role !== 'learner' && role !== 'parent') failure(403, 'FORBIDDEN', 'Invoice access denied');
  res.set('Cache-Control', 'private, no-store');
  const { rows: [data] } = await pool.query(
    "SELECT row_to_json(b) AS bill, " +
    " (SELECT COALESCE(json_agg(x ORDER BY x.id),'[]'::json) FROM (" +
    "   SELECT id, slot_id, category, description, base::text, gst_pct::text, gst::text" +
    "   FROM public.invoice_items WHERE invoice_id=b.id) x) AS items," +
    " (SELECT COALESCE(json_agg(p ORDER BY p.id),'[]'::json) FROM (" +
    "   SELECT id, amount::text, method, paid_at FROM public.payments WHERE invoice_id=b.id) p) AS payments" +
    " FROM (SELECT id, enrollment_id, bill_no, issued_at, due_on::text," +
    " school::text, government::text, tax::text, total::text, paid::text, outstanding::text FROM public.bills) b" +
    " JOIN public.enrollments e ON e.id=b.enrollment_id JOIN public.learners l ON l.id=e.learner_id" +
    " WHERE b.id=$1 AND ($2 IN ('office','owner') OR ($2='learner' AND l.user_id=$3)" +
    " OR ($2='parent' AND EXISTS (SELECT 1 FROM public.guardians g" +
    " WHERE g.learner_id=l.id AND g.user_id=$3 AND g.pays_fees)))",
    [req.params.id, role, actorId]);
  if (!data) failure(404, 'NOT_FOUND', 'Invoice not found');
  return res.json({ data });
});

router.post('/payments', requireAuth, staffOnly, async (req, res) => {
  const { invoice_id: invoiceId, amount, method } = req.body || {};
  const key = req.get('Idempotency-Key');
  if (!key || !/^[A-Za-z0-9._:-]{1,128}$/.test(key)) {
    failure(400, 'INVALID_IDEMPOTENCY_KEY', 'Provide a valid Idempotency-Key header');
  }
  if (!validId(invoiceId) || typeof amount !== 'string' || !/^\d{1,10}(\.\d{1,2})?$/.test(amount) ||
      Number(amount) <= 0 || !methods.has(method)) {
    failure(400, 'INVALID_INPUT', 'Provide invoice_id, a positive decimal amount string and cash, card or upi');
  }

  const { replay, data } = await transaction(req, res, async client => {
    // Serialize the same request key even when two requests target different invoices.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('firstgear-payment:' || $1, 0))", [key]);
    const { rows: [previous] } = await client.query(
      'SELECT received_by FROM public.payments WHERE request_key=$1', [key]);
    if (!previous && !await readBill(client, invoiceId)) failure(404, 'NOT_FOUND', 'Invoice not found');
    const { rows: [{ payment_id }] } = await client.query(
      'SELECT public.take_payment($1,$2,$3,$4,$5) AS payment_id',
      [invoiceId, amount, method, key, req.user.id]);

    if (previous) {
      const { rows: [receipt] } = await client.query(
        'SELECT result FROM public.operation_results WHERE actor_id=$1 AND scope=$2 AND request_key=$3',
        [previous.received_by, PAYMENT_SCOPE, key]);
      return { replay: true, data: receipt?.result ?? { payment_id, bill: await readBill(client, invoiceId) } };
    }

    const result = { payment_id, bill: await readBill(client, invoiceId) };
    await client.query(
      'INSERT INTO public.operation_results(actor_id,scope,request_key,input_digest,result) VALUES ($1,$2,$3,$4,$5)',
      [req.user.id, PAYMENT_SCOPE, key, JSON.stringify([Number(invoiceId), Number(amount), method]), result]);
    return { replay: false, data: result };
  });
  return res.status(replay ? 200 : 201).json({ data });
});

router.post('/invoices/extras', requireAuth, staffOnly, async (req, res) => {
  const { slot_id: slotId } = req.body || {};
  if (!validId(slotId)) failure(400, 'INVALID_INPUT', 'Provide a valid slot_id');

  const { replay, bill } = await transaction(req, res, async client => {
    const { rowCount } = await client.query(
      "SELECT id FROM public.slots WHERE id=$1 AND kind IN ('extra','refresher') FOR UPDATE", [slotId]);
    if (!rowCount) failure(404, 'NOT_FOUND', 'Extra or refresher slot not found');
    const { rows: [existing] } = await client.query(
      'SELECT invoice_id FROM public.invoice_items WHERE slot_id=$1', [slotId]);
    if (existing) return { replay: true, bill: await readBill(client, existing.invoice_id) };
    const { rows: [lesson] } = await client.query(
      'SELECT enrollment_id, kind, price FROM public.unbilled_lessons WHERE slot_id=$1', [slotId]);
    if (!lesson || lesson.price === null || Number(lesson.price) <= 0) {
      failure(422, 'SLOT_NOT_BILLABLE', 'This lesson has no billable charge yet');
    }
    const invoiceId = await createInvoice(client, lesson.enrollment_id);
    const description = lesson.kind === 'extra' ? 'Extra driving lesson' : 'Refresher lesson';
    await addSchoolCharge(client, invoiceId, description, lesson.price, lesson.kind, slotId);
    return { replay: false, bill: await readBill(client, invoiceId) };
  });
  return res.status(replay ? 200 : 201).json({ data: { bill } });
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.billingCode) {
    return res.status(error.status).json({ error: { code: error.billingCode, message: error.message } });
  }
  if (error.code === 'P0001' && error.message === 'key reused') {
    return res.status(409).json({ error: { code: 'IDEMPOTENCY_KEY_REUSED', message: 'Payment key was used with different details' } });
  }
  if (error.code === 'P0001' && error.message === 'overpayment') {
    return res.status(422).json({ error: { code: 'OVERPAYMENT', message: 'Amount is more than the outstanding balance' } });
  }
  console.error('Billing request failed:', error.code || error.name);
  return res.status(500).json({ error: { code: 'BILLING_ERROR', message: 'Billing request failed' } });
});

module.exports = router;
