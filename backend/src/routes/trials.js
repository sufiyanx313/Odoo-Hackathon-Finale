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
const TRIAL_AVAILABILITY_QUERY = `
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

// The handover q.book, limited to W3: a trial belongs to an enquiry, not an enrollment.
const BOOK_TRIAL_QUERY = `
INSERT INTO public.slots
  (kind, learner_id, enrollment_id, enquiry_id, instructor_id, vehicle_id,
   starts_at, ends_at, pickup_address)
VALUES ('trial', $1, NULL, $2, $3, $4, $5, $6, $7)
RETURNING id, kind, learner_id, enquiry_id, instructor_id, vehicle_id,
          starts_at, ends_at, pickup_address, status`;

const TRIAL_RULE_ERRORS = new Map([
  ['outside school hours', 'OUTSIDE_HOURS'],
  ['wrong duration', 'WRONG_DURATION'],
  ['instructor not available', 'INSTRUCTOR_UNAVAILABLE'],
  ['invalid instructor', 'INSTRUCTOR_UNAVAILABLE'],
  ['invalid vehicle', 'VEHICLE_UNAVAILABLE'],
  ['vehicle unavailable', 'VEHICLE_UNAVAILABLE'],
]);

function errorResponse(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

function requireStaff(req, res, next) {
  if (!STAFF_ROLES.has(req.user.role)) {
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

function trialStart(value) {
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

router.get('/availability', requireAuth, requireStaff, async (req, res) => {
  const { enquiry_id: enquiryId, date } = req.query;
  if (!positiveId(enquiryId) || !validDate(date)) {
    return errorResponse(res, 400, 'INVALID_INPUT', 'Provide an enquiry_id and a valid date (YYYY-MM-DD)');
  }

  try {
    const { rows: [enquiry] } = await pool.query(TRIAL_ENQUIRY_QUERY, [Number(enquiryId)]);
    if (!enquiry || enquiry.lost_at) return enquiryError(res, enquiry);

    const { rows } = await pool.query(TRIAL_AVAILABILITY_QUERY, [
      date, TRIAL_MINUTES[enquiry.vehicle_type], enquiry.vehicle_type,
      enquiry.wants_woman, enquiry.learner_id,
    ]);
    return res.json({ data: rows });
  } catch (error) {
    console.error('Trial availability failed:', error.code || 'TRIAL_AVAILABILITY_ERROR');
    return errorResponse(res, 500, 'TRIAL_AVAILABILITY_ERROR', 'Failed to load trial availability');
  }
});

router.post('/slots', requireAuth, requireStaff, async (req, res) => {
  const { kind, enquiry_id: enquiryId, instructor_id: instructorId,
    vehicle_id: vehicleId, starts_at: startsAt, pickup_address: pickupAddress } = req.body || {};
  const start = trialStart(startsAt);

  if (kind !== 'trial' || ![enquiryId, instructorId, vehicleId].every(positiveId) ||
      !start || (pickupAddress != null && typeof pickupAddress !== 'string')) {
    return errorResponse(res, 400, 'INVALID_INPUT',
      'Provide kind=trial, enquiry_id, instructor_id, vehicle_id and starts_at with a timezone offset');
  }
  if (start.getTime() <= Date.now()) {
    return errorResponse(res, 422, 'PAST_BOOKING', 'A trial must start in the future');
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

    const { rows: [enquiry] } = await client.query(TRIAL_ENQUIRY_QUERY + ' FOR UPDATE OF e', [Number(enquiryId)]);
    if (!enquiry || enquiry.lost_at) {
      await client.query('ROLLBACK');
      return enquiryError(res, enquiry);
    }

    const end = new Date(start.getTime() + TRIAL_MINUTES[enquiry.vehicle_type] * 60_000);
    const { rows: [slot] } = await client.query(BOOK_TRIAL_QUERY, [
      enquiry.learner_id, enquiry.id, Number(instructorId), Number(vehicleId),
      start.toISOString(), end.toISOString(), pickupAddress?.trim() || null,
    ]);
    await client.query('COMMIT');
    return res.status(201).json({ data: { slot } });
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
    const ruleCode = error.code === 'P0001' && TRIAL_RULE_ERRORS.get(error.message);
    if (ruleCode) return errorResponse(res, 422, ruleCode, error.message);

    console.error('Trial booking failed:', error.code || 'TRIAL_BOOKING_ERROR');
    return errorResponse(res, 500, 'TRIAL_BOOKING_ERROR', 'Failed to book the trial');
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
