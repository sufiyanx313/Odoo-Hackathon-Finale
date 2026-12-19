
const { randomUUID } = require('node:crypto');
const express = require('express');
const pool = require('../db/db.cjs');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
const roles = new Set(['owner', 'office', 'fleet']);
const kinds = new Set(['fuel', 'service', 'repair', 'insurance', 'puc', 'registration', 'other']);
const fields = `id, vehicle_id, kind, occurred_at, due_on::text, amount,
  odometer, litres, details, resolved_at`;

function fleetOnly(req, res, next) {
  if (roles.has(req.user.role)) return next();
  return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Fleet, office or owner access required' } });
}

function validId(id) {
  return ['string', 'number'].includes(typeof id) && /^[1-9]\d*$/.test(id) && Number(id) <= 2147483647;
}

function validDate(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validTimestamp(value) {
  return typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value) &&
    validDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
}

function decimal(value, pattern) {
  return ['string', 'number'].includes(typeof value) && pattern.test(String(value));
}

function notFound(res) {
  return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Vehicle not found' } });
}

router.get('/vehicles', requireAuth, fleetOnly, async (req, res) => {
  const { vehicle_id: id } = req.query;
  if (id !== undefined && !validId(id)) {
    return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Provide a valid vehicle_id' } });
  }
  res.set('Cache-Control', 'private, no-store');
  const { rows } = await pool.query(`
    SELECT v.id, v.plate, v.label, v.vehicle_type, v.dual_control, v.active, v.manager_id,
           due.due_on::text AS next_due_on, due.kind AS next_due_kind
    FROM public.vehicles v
    LEFT JOIN LATERAL (
      SELECT e.due_on, e.kind FROM public.vehicle_events e
      WHERE e.vehicle_id=v.id AND e.resolved_at IS NULL AND e.due_on IS NOT NULL
      ORDER BY e.due_on, e.id LIMIT 1
    ) due ON true
    WHERE ($1::int IS NULL OR v.id=$1)
    ORDER BY v.active DESC, v.label, v.id`, [id ?? null]);
  if (id === undefined) return res.json({ data: rows });
  if (!rows.length) return notFound(res);

  const { rows: events } = await pool.query(`
    SELECT ${fields} FROM public.vehicle_events
    WHERE vehicle_id=$1 ORDER BY occurred_at DESC, id DESC LIMIT 50`, [id]);
  return res.json({ data: { vehicle: rows[0], events } });
});

router.post('/vehicle-events', requireAuth, fleetOnly, async (req, res) => {
  const {
    vehicle_id: id, kind, occurred_at: occurredAt = null, due_on: dueOn = null,
    amount = '0', odometer = null, litres = null, details = null,
  } = req.body || {};
  if (!validId(id) || !kinds.has(kind) ||
      (occurredAt !== null && !validTimestamp(occurredAt)) ||
      (dueOn !== null && !validDate(dueOn)) ||
      !decimal(amount, /^\d{1,10}(?:\.\d{1,2})?$/) ||
      (odometer !== null && (!Number.isInteger(odometer) || odometer < 0 || odometer > 2147483647)) ||
      (litres !== null && (!decimal(litres, /^\d{1,6}(?:\.\d{1,2})?$/) || Number(litres) <= 0)) ||
      (details !== null && (typeof details !== 'string' || details.length > 2000))) {
    return res.status(400).json({ error: { code: 'INVALID_EVENT', message: 'Provide a valid vehicle, event type and event details' } });
  }

  const requestId = req.get('X-Request-Id') || randomUUID();
  res.set('X-Request-Id', requestId);
  const client = await pool.connect();
  let event;
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('fg.actor',$1,true), set_config('fg.request',$2,true)",
      [String(req.user.id), requestId]);
    const { rows } = await client.query(`
      INSERT INTO public.vehicle_events(vehicle_id, kind, occurred_at, due_on, amount, odometer, litres, details)
      SELECT id, $2, COALESCE($3::timestamptz, now()), $4, $5, $6, $7, $8
      FROM public.vehicles WHERE id=$1
      RETURNING ${fields}`, [id, kind, occurredAt, dueOn, amount, odometer, litres, details?.trim() || null]);
    event = rows[0];
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return event ? res.status(201).json({ data: event }) : notFound(res);
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  console.error('Fleet request failed:', error.code || error.name);
  return res.status(500).json({ error: { code: 'FLEET_ERROR', message: 'Fleet request failed' } });
});

module.exports = router;
