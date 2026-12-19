
const { randomUUID } = require('node:crypto');
const express = require('express');
const pool = require('../db/db.cjs');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
const roles = new Set(['owner', 'office', 'fleet']);
const kinds = new Set(['fine', 'breakdown', 'fuel', 'service', 'repair', 'insurance', 'puc', 'registration', 'other']);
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

async function fleetTransaction(req, res, work) {
  const requestId = req.get('X-Request-Id') || randomUUID();
  res.set('X-Request-Id', requestId);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('fg.actor',$1,true), set_config('fg.request',$2,true)",
      [String(req.user.id), requestId]);
    const data = await work(client);
    await client.query('COMMIT');
    return data;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const strandedQuery = `
  SELECT s.id AS slot_id, s.vehicle_id, v.label AS vehicle_label, s.instructor_id,
         s.kind, s.starts_at, s.ends_at, s.status
  FROM public.stranded s JOIN public.vehicles v ON v.id=s.vehicle_id
  LEFT JOIN public.instructors i ON i.id=s.instructor_id
  WHERE ($1::int IS NULL OR s.vehicle_id=$1)
    AND ($2::int IS NULL OR i.user_id=$2)
    AND s.ends_at > clock_timestamp()
  ORDER BY s.starts_at, s.id`;

router.get('/fleet/stranded', requireAuth, fleetOnly, async (req, res) => {
  const { vehicle_id: id } = req.query;
  if (id !== undefined && !validId(id)) {
    return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Provide a valid vehicle_id' } });
  }
  res.set('Cache-Control', 'private, no-store');
  const { rows } = await pool.query(strandedQuery, [id ?? null, null]);
  return res.json({ data: rows });
});

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, fleetCode: code });
}

async function lockBreakdownVehicle(client, id) {
  const { rows: [vehicle] } = await client.query(
    'SELECT id, active FROM public.vehicles WHERE id=$1 FOR UPDATE', [id]);
  if (!vehicle) fail(404, 'NOT_FOUND', 'Vehicle not found');
  return vehicle;
}

async function prepareBreakdown(client, id, actor, occurredAt) {
  await lockBreakdownVehicle(client, id);
  if (actor.role === 'instructor') {
    const { rowCount } = await client.query(`
      SELECT 1 FROM public.slots s JOIN public.instructors i ON i.id=s.instructor_id
      WHERE s.vehicle_id=$1 AND i.user_id=$2 AND s.status IN ('booked','completed')
        AND (s.starts_at AT TIME ZONE 'Asia/Kolkata')::date =
            (now() AT TIME ZONE 'Asia/Kolkata')::date LIMIT 1`, [id, actor.id]);
    if (!rowCount) fail(403, 'FORBIDDEN', 'Report a breakdown for a vehicle assigned to you today');
  }

  const { rows: [incident] } = await client.query(`
    SELECT id FROM public.vehicle_events
    WHERE vehicle_id=$1 AND kind='breakdown' AND resolved_at IS NULL LIMIT 1`, [id]);
  if (incident) fail(409, 'BREAKDOWN_ALREADY_OPEN', 'This vehicle already has an open breakdown report');

  const { rows } = await client.query(`
    SELECT id FROM public.slots
    WHERE vehicle_id=$1 AND kind<>'garage' AND status='booked'
      AND ends_at > clock_timestamp() AND ends_at > COALESCE($2::timestamptz, now())
    ORDER BY starts_at, id`, [id, occurredAt]);
  return rows.map(row => row.id);
}

async function breakdownResult(client, event, affectedIds, actor) {
  const { rows: moved } = await client.query(`
    SELECT s.id AS slot_id, s.vehicle_id, v.label AS vehicle_label, s.starts_at,
           s.ends_at, s.status, i.user_id AS instructor_user_id
    FROM public.slots s JOIN public.vehicles v ON v.id=s.vehicle_id
    LEFT JOIN public.instructors i ON i.id=s.instructor_id
    WHERE s.id=ANY($1::int[]) AND s.vehicle_id<>$2 AND s.status='booked'
    ORDER BY s.starts_at, s.id`, [affectedIds, event.vehicle_id]);

  // The installed trigger only creates a change notice for moves over 24 hours away.
  // Add an immediate notice when a replacement has no pending change notice.
  await client.query(`
    INSERT INTO public.notifications(event_key, recipient_id, destination, slot_id, kind, body, send_at)
    SELECT 'replacement:' || $1 || ':' || s.id, l.user_id,
           CASE WHEN l.user_id IS NULL THEN l.phone END, s.id, 'change',
           'Replacement vehicle: ' || v.label || '. Your lesson time is unchanged.', now()
    FROM public.slots s JOIN public.learners l ON l.id=s.learner_id
    JOIN public.vehicles v ON v.id=s.vehicle_id
    WHERE s.id=ANY($2::int[])
      AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.slot_id=s.id
        AND n.kind='change' AND n.status IN ('pending','sending'))
    ON CONFLICT(event_key) DO NOTHING`, [event.id, moved.map(slot => slot.slot_id)]);

  const { rows: stranded } = await client.query(strandedQuery,
    [event.vehicle_id, actor.role === 'instructor' ? actor.id : null]);

  // For a booked session that has already started, leave the assignment in place
  // and queue a delay if the breakdown trigger did not process that slot.
  await client.query(`
    WITH running AS (
      SELECT s.id, l.user_id, l.phone FROM public.stranded s
      JOIN public.learners l ON l.id=s.learner_id
      WHERE s.vehicle_id=$2 AND s.starts_at<$3 AND s.ends_at>clock_timestamp()
    ), cancelled AS (
      UPDATE public.notifications n SET status='cancelled'
      FROM running r WHERE n.slot_id=r.id AND n.status='pending'
        AND n.kind IN ('lesson','change') RETURNING n.id
    )
    INSERT INTO public.notifications(event_key, recipient_id, destination, slot_id, kind, body, send_at)
    SELECT 'delay:' || $1 || ':' || id, user_id, CASE WHEN user_id IS NULL THEN phone END,
           id, 'change', 'Vehicle unavailable. Please contact the office for a replacement.', now()
    FROM running ON CONFLICT(event_key) DO NOTHING`, [event.id, event.vehicle_id, event.occurred_at]);

  const reassigned = moved
    .filter(slot => actor.role !== 'instructor' || slot.instructor_user_id === actor.id)
    .map(({ instructor_user_id, ...slot }) => slot);
  return { ...event, reassigned, stranded };
}
const FINE_TRACE_FIELDS = `
  SELECT e.amount, e.due_on::text, e.details, e.resolved_at, v.label AS vehicle_label, v.plate,
         f.event_id, f.vehicle_id, f.occurred_at, f.slot_id, f.learner_id, f.staff_id,
         CASE WHEN f.learner_id IS NOT NULL THEN 'learner'
              WHEN f.staff_id IS NOT NULL THEN 'staff' ELSE 'unknown' END AS driver_type,
         COALESCE(l.full_name, u.full_name) AS driver_name
  FROM public.fine_trace f
  LEFT JOIN public.learners l ON l.id=f.learner_id
  LEFT JOIN public.users u ON u.id=f.staff_id
  JOIN public.vehicle_events e ON e.id=f.event_id
  JOIN public.vehicles v ON v.id=f.vehicle_id`;

router.get('/fleet/fines', requireAuth, fleetOnly, async (req, res) => {
  const { vehicle_id: id } = req.query;
  if (id !== undefined && !validId(id)) {
    return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Provide a valid vehicle_id' } });
  }
  res.set('Cache-Control', 'private, no-store');
  const { rows } = await pool.query(FINE_TRACE_FIELDS + `
    WHERE ($1::int IS NULL OR f.vehicle_id=$1)
    ORDER BY f.occurred_at DESC, f.event_id DESC`, [id ?? null]);
  return res.json({ data: rows });
});

router.post('/vehicle-events', requireAuth, async (req, res) => {
  const {
    vehicle_id: id, kind, occurred_at: occurredAt = null, due_on: dueOn = null,
    amount = '0', odometer = null, litres = null, details = null,
  } = req.body || {};
  const breakdown = kind === 'breakdown';
  const fine = kind === 'fine';
  const instructor = req.user.role === 'instructor';
  if (!roles.has(req.user.role) && !(instructor && breakdown)) {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Vehicle event access denied' } });
  }
  if (fine && (!validTimestamp(occurredAt) || Date.parse(occurredAt) > Date.now())) {
    return res.status(400).json({ error: { code: 'INVALID_FINE_TIME', message: 'Provide the actual incident time with a timezone offset' } });
  }
  if (!validId(id) || !kinds.has(kind) ||
      (occurredAt !== null && (!validTimestamp(occurredAt) || (breakdown && Date.parse(occurredAt) > Date.now()))) ||
      (dueOn !== null && !validDate(dueOn)) ||
      !decimal(amount, /^\d{1,10}(?:\.\d{1,2})?$/) ||
      (odometer !== null && (!Number.isInteger(odometer) || odometer < 0 || odometer > 2147483647)) ||
      (litres !== null && (!decimal(litres, /^\d{1,6}(?:\.\d{1,2})?$/) || Number(litres) <= 0)) ||
      (details !== null && (typeof details !== 'string' || details.length > 2000))) {
    return res.status(400).json({ error: { code: 'INVALID_EVENT', message: 'Provide a valid vehicle, event type and event details' } });
  }

  const event = await fleetTransaction(req, res, async client => {
    const affectedIds = breakdown ? await prepareBreakdown(client, id, req.user, occurredAt) : [];
    const { rows: [created] } = await client.query(`
      INSERT INTO public.vehicle_events(vehicle_id, kind, occurred_at, due_on, amount, odometer, litres, details)
      SELECT id, $2, COALESCE($3::timestamptz, now()), $4, $5, $6, $7, $8
      FROM public.vehicles WHERE id=$1
      RETURNING ${fields}`, [id, kind, occurredAt, dueOn, amount, odometer, litres, details?.trim() || null]);
    if (!created) return null;
    if (breakdown) return breakdownResult(client, created, affectedIds, req.user);
    if (!fine) return created;

    const { rows: [trace] } = await client.query(FINE_TRACE_FIELDS + ' WHERE f.event_id=$1', [created.id]);
    return { ...created, ...trace };
  });
  return event ? res.status(201).json({ data: event }) : notFound(res);
});

router.post('/vehicle-events/:id/resolve', requireAuth, fleetOnly, async (req, res) => {
  const { id } = req.params;
  if (!validId(id)) fail(400, 'INVALID_INPUT', 'Provide a valid breakdown event ID');

  const data = await fleetTransaction(req, res, async client => {
    const { rows: [incident] } = await client.query(
      "SELECT vehicle_id FROM public.vehicle_events WHERE id=$1 AND kind='breakdown'", [id]);
    if (!incident) fail(404, 'NOT_FOUND', 'Breakdown event not found');
    let vehicle = await lockBreakdownVehicle(client, incident.vehicle_id);
    const { rows: [event] } = await client.query(`
      UPDATE public.vehicle_events SET resolved_at=clock_timestamp()
      WHERE id=$1 AND resolved_at IS NULL RETURNING ${fields}`, [id]);

    if (!event) {
      const { rows: [resolved] } = await client.query(
        `SELECT ${fields} FROM public.vehicle_events WHERE id=$1`, [id]);
      return { event: resolved, vehicle };
    }

    const { rows: [reactivated] } = await client.query(`
      UPDATE public.vehicles v SET active=true
      WHERE v.id=$1 AND NOT EXISTS (SELECT 1 FROM public.vehicle_events e
        WHERE e.vehicle_id=v.id AND e.kind='breakdown' AND e.resolved_at IS NULL)
      RETURNING v.id, v.active`, [incident.vehicle_id]);
    if (reactivated) {
      vehicle = reactivated;
      await client.query(`
        UPDATE public.notifications n SET status='cancelled'
        FROM public.slots s
        WHERE n.slot_id=s.id AND s.vehicle_id=$1 AND s.status='booked'
          AND s.starts_at>clock_timestamp() AND n.status='pending'
          AND n.event_key=('delay:' || $2 || ':' || s.id)`, [vehicle.id, event.id]);
    }
    return { event, vehicle };
  });
  return res.json({ data });
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.fleetCode) return res.status(error.status).json({ error: { code: error.fleetCode, message: error.message } });
  console.error('Fleet request failed:', error.code || error.name);
  return res.status(500).json({ error: { code: 'FLEET_ERROR', message: 'Fleet request failed' } });
});

module.exports = router;
