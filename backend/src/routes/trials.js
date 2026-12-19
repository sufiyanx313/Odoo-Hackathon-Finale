const { randomUUID } = require('node:crypto');
const express = require('express');
const pool = require('../db/db.cjs');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
const STAFF_ROLES = new Set(['owner', 'office']);
const TRIAL_MINUTES = { car: 45, scooter: 30 };

const TRIAL_ENQUIRY_QUERY = `
SELECT e.id, e.learner_id, e.vehicle_type, e.lost_at, COALESCE(l.wants_woman, false) AS wants_woman
FROM public.enquiries e
JOIN public.learners l ON l.id = e.learner_id
WHERE e.id = $1`;

// Batch the handover q.available conditions across the school's 15-minute starts.
const AVAILABILITY_QUERY = `
WITH times AS (
  SELECT slot_start AS starts_at, slot_start + make_interval(mins => $2::int) AS ends_at
  FROM generate_series(
    ($1::date + time '06:00') AT TIME ZONE 'Asia/Kolkata',
    (($1::date + time '20:00') AT TIME ZONE 'Asia/Kolkata') - make_interval(mins => $2::int),
    interval '15 minutes'
  ) AS candidates(slot_start)
  WHERE slot_start > statement_timestamp()
)
SELECT t.starts_at, t.ends_at,
       jsonb_agg(jsonb_build_object(
         'instructor_id', i.id, 'instructor_name', u.full_name,
         'vehicle_id', v.id, 'vehicle_label', v.label
       ) ORDER BY i.id, v.id) AS options
FROM times t
JOIN public.shifts sh ON sh.starts_at <= t.starts_at AND sh.ends_at >= t.ends_at
JOIN public.instructors i ON i.id = sh.instructor_id
JOIN public.users u ON u.id = i.user_id AND u.active
JOIN public.vehicles v ON v.active AND v.vehicle_type = $3
WHERE (v.dual_control OR $3 = 'scooter')
  AND i.qualification IN ('both', $3)
  AND (NOT $4::boolean OR i.gender = 'female')
  AND NOT EXISTS (
    SELECT 1 FROM public.slots s
    WHERE s.status <> 'cancelled'
      AND (s.instructor_id = i.id OR s.vehicle_id = v.id OR s.learner_id = $5)
      AND s.starts_at < t.ends_at AND s.ends_at > t.starts_at
  )
GROUP BY t.starts_at, t.ends_at
ORDER BY t.starts_at`;

// The handover q.book with pickup type for regular lessons.
const BOOK_SLOT_QUERY = `
INSERT INTO public.slots
  (kind, learner_id, enrollment_id, enquiry_id, instructor_id, vehicle_id,
   starts_at, ends_at, pickup_address, pickup_type)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
RETURNING id, kind, learner_id, enrollment_id, enquiry_id, instructor_id, vehicle_id,
          starts_at, ends_at, pickup_address, pickup_type, status`;

const BOOKING_RULE_ERRORS = new Map([
  ['outside school hours', 'OUTSIDE_HOURS'],
  ['lesson quota full', 'LESSON_QUOTA_FULL'],
  ['wrong duration', 'WRONG_DURATION'],
  ['instructor not available', 'INSTRUCTOR_UNAVAILABLE'],
  ['invalid instructor', 'INSTRUCTOR_UNAVAILABLE'],
  ['invalid vehicle', 'VEHICLE_UNAVAILABLE'],
  ['vehicle unavailable', 'VEHICLE_UNAVAILABLE'],
]);

function errorResponse(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

function requireScheduler(req, res, next) {
  if (!STAFF_ROLES.has(req.user.role) && req.user.role !== 'learner') {
    return errorResponse(res, 403, 'FORBIDDEN', 'Office or owner access required');
  }
  return next();
}

function positiveId(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))) {
    return false;
  }
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && id <= 2147483647;
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
    return false;
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function bookingStart(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value) ||
      !validDate(value.slice(0, 10))) {
    return null;
  }
  const start = new Date(value);
  return Number.isFinite(start.getTime()) ? start : null;
}

function enquiryError(res, enquiry) {
  if (!enquiry) return errorResponse(res, 404, 'NOT_FOUND', 'Enquiry not found');
  if (enquiry.lost_at) return errorResponse(res, 409, 'ENQUIRY_LOST', 'The enquiry is marked lost');
  return null;
}

const LESSON_ENROLLMENT_QUERY = `
SELECT e.id, e.learner_id, e.status, l.user_id, c.vehicle_type, c.minutes,
       c.pickup, c.included, COALESCE(l.wants_woman, false) AS wants_woman
FROM public.enrollments e
JOIN public.learners l ON l.id = e.learner_id
JOIN public.courses c ON c.id = e.course_id
WHERE e.id = $1`;

const BALANCE_QUERY = `
SELECT included, completed::int, late_cancelled::int, reserved::int,
       remaining::int, bookable::int
FROM public.course_balance WHERE enrollment_id = $1`;

async function courseBalance(client, enrollmentId) {
  const { rows: [balance] } = await client.query(BALANCE_QUERY, [enrollmentId]);
  return balance;
}

function bookingContextError(res, context, booking, actor) {
  if (!booking) {
    if (!STAFF_ROLES.has(actor.role)) {
      return errorResponse(res, 403, 'FORBIDDEN', 'Office or owner access required');
    }
    return enquiryError(res, context);
  }
  if (!context || (!STAFF_ROLES.has(actor.role) && context.user_id !== actor.id)) {
    return errorResponse(res, 404, 'NOT_FOUND', 'Enrollment not found');
  }
  return null;
}

function activeLessonError(res, enrollment) {
  if (enrollment.status !== 'active' || enrollment.included === 0) {
    return errorResponse(res, 409, 'LESSON_UNAVAILABLE', 'Enrollment does not allow regular lesson booking');
  }
  return null;
}

router.get('/enrollments/:id/balance', requireAuth, requireScheduler, async (req, res) => {
  if (!positiveId(req.params.id)) {
    return errorResponse(res, 400, 'INVALID_INPUT', 'Provide a valid enrollment ID');
  }

  try {
    const { rows: [enrollment] } = await pool.query(LESSON_ENROLLMENT_QUERY, [req.params.id]);
    const denied = bookingContextError(res, enrollment, true, req.user);
    if (denied) return denied;
    return res.json({ data: await courseBalance(pool, enrollment.id) });
  } catch (error) {
    console.error('Course balance lookup failed:', error.code || 'COURSE_BALANCE_ERROR');
    return errorResponse(res, 500, 'COURSE_BALANCE_ERROR', 'Failed to load course balance');
  }
});

router.get('/availability', requireAuth, requireScheduler, async (req, res) => {
  const { enquiry_id: enquiryId, enrollment_id: enrollmentId, date } = req.query;
  const lesson = enrollmentId !== undefined;
  if ((lesson && enquiryId !== undefined) || !positiveId(lesson ? enrollmentId : enquiryId) || !validDate(date)) {
    return errorResponse(res, 400, 'INVALID_INPUT', 'Provide one enquiry_id or enrollment_id and a valid date (YYYY-MM-DD)');
  }
  if (!lesson && !STAFF_ROLES.has(req.user.role)) {
    return errorResponse(res, 403, 'FORBIDDEN', 'Office or owner access required');
  }

  try {
    const { rows: [context] } = await pool.query(
      lesson ? LESSON_ENROLLMENT_QUERY : TRIAL_ENQUIRY_QUERY,
      [lesson ? enrollmentId : enquiryId],
    );
    const denied = bookingContextError(res, context, lesson, req.user);
    if (denied) return denied;
    if (lesson) {
      const unavailable = activeLessonError(res, context);
      if (unavailable) return unavailable;
      const balance = await courseBalance(pool, context.id);
      if (balance.bookable <= 0) return res.json({ data: [] });
    }

    const { rows } = await pool.query(AVAILABILITY_QUERY, [
      date, lesson ? context.minutes : TRIAL_MINUTES[context.vehicle_type],
      context.vehicle_type, context.wants_woman, context.learner_id,
    ]);
    return res.json({ data: rows });
  } catch (error) {
    console.error('Availability failed:', error.code || 'AVAILABILITY_ERROR');
    return errorResponse(res, 500, 'AVAILABILITY_ERROR', 'Failed to load availability');
  }
});


router.post('/slots', requireAuth, requireScheduler, async (req, res) => {
  const { kind, enquiry_id: enquiryId, enrollment_id: enrollmentId, instructor_id: instructorId,
    vehicle_id: vehicleId, starts_at: startsAt, pickup_address: pickupAddress, pickup_type: pickupType } = req.body || {};
  const lesson = kind === 'lesson';
  const start = bookingStart(startsAt);
  if (!lesson && kind === 'trial' && !STAFF_ROLES.has(req.user.role)) {
    return errorResponse(res, 403, 'FORBIDDEN', 'Office or owner access required');
  }
  if ((!lesson && kind !== 'trial') || (lesson ? enquiryId != null : enrollmentId != null) ||
      ![lesson ? enrollmentId : enquiryId, instructorId, vehicleId].every(positiveId) ||
      !start || (pickupAddress != null && typeof pickupAddress !== 'string')) {
    return errorResponse(res, 400, 'INVALID_INPUT',
      'Provide the booking kind, enquiry or enrollment ID, instructor, vehicle and start with timezone offset');
  }
  const address = pickupAddress?.trim() || null;
  const pickup = lesson ? (pickupType ?? (address ? 'home' : 'school')) : 'unknown';
  if (lesson && (!['home', 'school'].includes(pickup) || (pickup === 'home') !== Boolean(address))) {
    return errorResponse(res, 422, 'INVALID_PICKUP', 'Home pickup requires an address. School pickup uses no address');
  }
  if (start.getTime() <= Date.now()) {
    return errorResponse(res, 422, 'PAST_BOOKING', 'The booking must start in the future');
  }
  const requestId = req.get('X-Request-Id') || randomUUID();
  res.setHeader('X-Request-Id', requestId);
  let client;

  try {
    client = await pool.connect();
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('fg.actor', $1, true), set_config('fg.request', $2, true)",
      [String(req.user.id), requestId],
    );

    const sql = lesson ? LESSON_ENROLLMENT_QUERY : TRIAL_ENQUIRY_QUERY;
    const { rows: [context] } = await client.query(sql + ' FOR UPDATE OF e', [lesson ? enrollmentId : enquiryId]);
    const denied = bookingContextError(res, context, lesson, req.user);
    if (denied) {
      await client.query('ROLLBACK');
      return denied;
    }
    if (lesson) {
      const unavailable = activeLessonError(res, context);
      if (unavailable) {
        await client.query('ROLLBACK');
        return unavailable;
      }
      if (pickup === 'home' && !context.pickup) {
        await client.query('ROLLBACK');
        return errorResponse(res, 422, 'INVALID_PICKUP', 'This course does not include home pickup');
      }
      if ((await courseBalance(client, context.id)).bookable <= 0) {
        await client.query('ROLLBACK');
        return errorResponse(res, 409, 'LESSON_QUOTA_FULL', 'No bookable lessons remaining');
      }
    }

    const duration = lesson ? context.minutes : TRIAL_MINUTES[context.vehicle_type];
    const end = new Date(start.getTime() + duration * 60_000);
    const { rows: [slot] } = await client.query(BOOK_SLOT_QUERY, [
      kind, context.learner_id, lesson ? context.id : null, lesson ? null : context.id,
      Number(instructorId), Number(vehicleId), start.toISOString(), end.toISOString(), address, pickup,
    ]);
    const data = { slot };
    if (lesson) data.balance = await courseBalance(client, context.id);
    await client.query('COMMIT');
    return res.status(201).json({ data });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        client.release(rollbackError);
        client = null;
      }
    }
    if (error.code === '23P01') {
      return errorResponse(res, 409, 'SLOT_CONFLICT', 'That instructor, vehicle or learner is already booked then');
    }
    if (error.code === '23503' || error.code === 'P0002') {
      return errorResponse(res, 422, 'INVALID_REFERENCE', 'A selected instructor or vehicle does not exist');
    }
    const ruleCode = error.code === 'P0001' && BOOKING_RULE_ERRORS.get(error.message);
    if (ruleCode) return errorResponse(res, 422, ruleCode, error.message);

    console.error('Trial booking failed:', error.code || 'TRIAL_BOOKING_ERROR');
    return errorResponse(res, 500, 'TRIAL_BOOKING_ERROR', 'Failed to book the trial');
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
