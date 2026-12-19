const { randomUUID } = require('node:crypto');
const express = require('express');
const pool = require('../db/db.cjs');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
const staffRoles = new Set(['owner', 'office']);

function validId(value) {
  return ['string', 'number'].includes(typeof value) &&
    /^[1-9]\d*$/.test(value) && Number(value) <= 2147483647;
}

function timestamp(value) {
  if (typeof value !== 'string' ||
      !/^[1-9]\d{3}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)) return NaN;
  const calendarDate = new Date(value.slice(0, 10) + 'T00:00:00Z');
  if (!Number.isFinite(calendarDate.valueOf()) || calendarDate.toISOString().slice(0, 10) !== value.slice(0, 10)) return NaN;
  return Date.parse(value);
}

function fail(status, code, message, details = {}) {
  throw Object.assign(new Error(message), { status, leaveCode: code, details });
}

function readMoves(moves, instructorId) {
  if (!Array.isArray(moves)) fail(400, 'INVALID_INPUT', 'Moves must be an array');
  const result = new Map();
  for (const move of moves) {
    const { slot_id: slot, instructor_id: replacement } = move || {};
    if (!validId(slot) || !validId(replacement) || Number(replacement) === instructorId || result.has(Number(slot))) {
      fail(400, 'INVALID_MOVE', 'Use each affected slot once and select a different instructor');
    }
    result.set(Number(slot), Number(replacement));
  }
  return result;
}

const SLOT_FIELDS = `id, kind, instructor_id, vehicle_id, starts_at, ends_at, status`;

async function eligibleReplacements(client, slotIds) {
  const { rows } = await client.query(`
    SELECT s.id AS slot_id, i.id AS instructor_id, u.full_name
    FROM public.slots s
    JOIN public.learners l ON l.id=s.learner_id
    LEFT JOIN public.enrollments e ON e.id=s.enrollment_id
    LEFT JOIN public.courses c ON c.id=e.course_id
    LEFT JOIN public.enquiries q ON q.id=s.enquiry_id
    LEFT JOIN public.vehicles v ON v.id=s.vehicle_id
    JOIN public.instructors i ON i.id<>s.instructor_id
    JOIN public.users u ON u.id=i.user_id AND u.active
    WHERE s.id=ANY($1::int[])
      AND i.qualification IN ('both', COALESCE(v.vehicle_type,c.vehicle_type,q.vehicle_type))
      AND (l.wants_woman IS NOT TRUE OR i.gender='female')
      AND (s.vehicle_id IS NULL OR (v.active AND (v.vehicle_type='scooter' OR v.dual_control)))
      AND EXISTS (SELECT 1 FROM public.shifts sh WHERE sh.instructor_id=i.id
        AND sh.starts_at<=s.starts_at AND sh.ends_at>=s.ends_at)
      AND NOT EXISTS (SELECT 1 FROM public.slots busy WHERE busy.instructor_id=i.id
        AND busy.status<>'cancelled' AND busy.starts_at<s.ends_at AND busy.ends_at>s.starts_at)
    ORDER BY s.id, u.full_name, i.id`, [slotIds]);
  const options = new Map();
  for (const { slot_id, ...replacement } of rows) {
    if (!options.has(slot_id)) options.set(slot_id, []);
    options.get(slot_id).push(replacement);
  }
  return options;
}

async function applyLeave(client, id, startsAt, endsAt, moves, reason) {
  const instructors = [...new Set([id, ...moves.values()])].sort((a, b) => a - b);
  const { rows: locked } = await client.query(`
    SELECT id FROM public.instructors WHERE id=ANY($1::int[]) ORDER BY id FOR UPDATE`, [instructors]);
  if (!locked.some(instructor => instructor.id === id)) fail(404, 'NOT_FOUND', 'Instructor not found');

  const { rows: conflicts } = await client.query(`
    SELECT ${SLOT_FIELDS}, starts_at<=clock_timestamp() AS started FROM public.slots
    WHERE instructor_id=$1 AND status<>'cancelled' AND starts_at<$3 AND ends_at>$2
    ORDER BY starts_at,id FOR UPDATE`, [id, startsAt, endsAt]);
  const existingLeave = conflicts.find(slot => slot.kind === 'leave');
  if (existingLeave) fail(409, 'LEAVE_OVERLAP', 'The instructor already has leave in this window', { slot_id: existingLeave.id });
  const unmovable = conflicts.filter(slot => slot.status !== 'booked' || slot.started);
  if (unmovable.length) {
    fail(409, 'LESSON_ALREADY_STARTED', 'The window overlaps a started or finished lesson', {
      slot_ids: unmovable.map(slot => slot.id),
    });
  }
  const affected = new Set(conflicts.map(slot => slot.id));
  if ([...moves.keys()].some(slot => !affected.has(slot))) {
    fail(409, 'LEAVE_SCHEDULE_CHANGED', 'One of the selected bookings no longer overlaps this leave');
  }

  const options = await eligibleReplacements(client, [...affected]);
  const pending = conflicts.flatMap(slot => {
    const candidates = options.get(slot.id) || [];
    const replacement = moves.get(slot.id);
    if (candidates.some(candidate => candidate.instructor_id === replacement)) return [];
    const { started, ...booking } = slot;
    return [{ ...booking, candidates }];
  });
  if (pending.length) {
    fail(409, 'LEAVE_REASSIGNMENT_REQUIRED', 'Select an eligible replacement for every affected booking', {
      bookings: pending,
    });
  }

  const reassigned = [];
  for (const slot of conflicts) {
    const { rows: [updated] } = await client.query(`
      UPDATE public.slots SET instructor_id=$2
      WHERE id=$1 AND status='booked' AND starts_at>clock_timestamp() RETURNING ${SLOT_FIELDS}`,
    [slot.id, moves.get(slot.id)]);
    if (!updated) fail(409, 'LEAVE_SCHEDULE_CHANGED', 'A lesson started before it could be reassigned');
    reassigned.push(updated);
  }

  const { rows: [leave] } = await client.query(`
    INSERT INTO public.slots(kind,instructor_id,starts_at,ends_at,remarks)
    VALUES('leave',$1,$2,$3,$4) RETURNING ${SLOT_FIELDS}`, [id, startsAt, endsAt, reason]);

  // The booking trigger already supplies change notices for moves over 24 hours away.
  await client.query(`
    INSERT INTO public.notifications(event_key, recipient_id, destination, slot_id, kind, body, send_at)
    SELECT 'instructor-leave:' || $1 || ':' || s.id, l.user_id,
           CASE WHEN l.user_id IS NULL THEN l.phone END, s.id, 'change',
           'Replacement instructor: ' || u.full_name || '. Your lesson time is unchanged.', now()
    FROM public.slots s JOIN public.learners l ON l.id=s.learner_id
    JOIN public.instructors i ON i.id=s.instructor_id JOIN public.users u ON u.id=i.user_id
    WHERE s.id=ANY($2::int[])
      AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.slot_id=s.id
        AND n.kind='change' AND n.status IN ('pending','sending'))
    ON CONFLICT(event_key) DO NOTHING`, [leave.id, reassigned.map(slot => slot.id)]);
  return { leave, reassigned };
}

router.post('/instructors/:id/leave', requireAuth, async (req, res) => {
  if (!staffRoles.has(req.user.role)) fail(403, 'FORBIDDEN', 'Office or owner access required');
  const { starts_at: startsAt, ends_at: endsAt, reason, moves = [] } = req.body || {};
  const begin = timestamp(startsAt);
  const end = timestamp(endsAt);
  if (!validId(req.params.id) || !Number.isFinite(begin) || !Number.isFinite(end) ||
      end <= begin || end <= Date.now() ||
      typeof reason !== 'string' || !reason.trim() || reason.length > 500) {
    fail(400, 'INVALID_INPUT', 'Provide an instructor, valid leave times with timezone, and a reason');
  }

  const id = Number(req.params.id);
  const assignment = readMoves(moves, id);
  const requestId = req.get('X-Request-Id') || randomUUID();
  res.set('X-Request-Id', requestId);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('fg.actor',$1,true), set_config('fg.request',$2,true), set_config('fg.reason',$3,true)",
      [String(req.user.id), requestId, reason.trim()]);
    const data = await applyLeave(client, id, startsAt, endsAt, assignment, reason.trim());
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
  if (error.leaveCode) {
    return res.status(error.status).json({ error: { code: error.leaveCode, message: error.message, ...error.details } });
  }
  if (['23P01', '40001', '40P01', 'P0001', 'P0002'].includes(error.code)) {
    return res.status(409).json({ error: { code: 'LEAVE_SCHEDULE_CHANGED', message: 'The schedule no longer permits this change. Refresh the bookings and try again.' } });
  }
  console.error('Instructor leave failed:', error.code || error.name);
  return res.status(500).json({ error: { code: 'LEAVE_ERROR', message: 'Could not record instructor leave' } });
});

module.exports = router;
