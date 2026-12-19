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
    WHERE s.status <> 'cancelled' AND s.id IS DISTINCT FROM $6::int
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
  const { enquiry_id: enquiryId, enrollment_id: enrollmentId, date, slot_id: movingSlotId } = req.query;
  const lesson = enrollmentId !== undefined;
  if ((lesson && enquiryId !== undefined) || !positiveId(lesson ? enrollmentId : enquiryId) || !validDate(date) ||
      (movingSlotId !== undefined && (!lesson || !positiveId(movingSlotId)))) {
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
      if (movingSlotId !== undefined) {
        const { rows: [movingSlot] } = await pool.query(
          "SELECT starts_at>=clock_timestamp()+interval '3 hours' AS can_move FROM public.slots WHERE id=$1 AND enrollment_id=$2 AND kind='lesson' AND status='booked'",
          [movingSlotId, context.id]);
        if (!movingSlot) return errorResponse(res, 404, 'NOT_FOUND', 'Booked lesson not found');
        if (!movingSlot.can_move) return errorResponse(res, 409, 'MOVE_CUTOFF', 'Move requires at least three hours before the current start');
      } else if (balance.bookable <= 0) {
        return res.json({ data: [] });
      }
    }

    const { rows } = await pool.query(AVAILABILITY_QUERY, [
      date, lesson ? context.minutes : TRIAL_MINUTES[context.vehicle_type],
      context.vehicle_type, context.wants_woman, context.learner_id, movingSlotId ?? null,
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

const LESSON_SLOT_FIELDS = `id, kind, learner_id, enrollment_id, instructor_id, vehicle_id,
  starts_at, ends_at, pickup_address, pickup_type, status, cancelled_at, late`;

function changeError(status, code, message) {
  return Object.assign(new Error(message), { changeStatus: status, code });
}

function validateLessonChangeContext(enrollment, actor) {
  if (!enrollment || (!STAFF_ROLES.has(actor.role) && enrollment.user_id !== actor.id)) {
    throw changeError(404, 'NOT_FOUND', 'Lesson not found');
  }
}

function changeFailure(res, error) {
  if (error.changeStatus) return errorResponse(res, error.changeStatus, error.code, error.message);
  if (error.code === '23P01') {
    return errorResponse(res, 409, 'SLOT_CONFLICT', 'That instructor, vehicle or learner is already booked then');
  }
  if (error.code === '23503' || error.code === 'P0002') {
    return errorResponse(res, 422, 'INVALID_REFERENCE', 'A selected instructor or vehicle does not exist');
  }
  const ruleCode = error.code === 'P0001' && BOOKING_RULE_ERRORS.get(error.message);
  if (ruleCode) return errorResponse(res, 422, ruleCode, error.message);
  console.error('Lesson change failed:', error.code || 'LESSON_CHANGE_ERROR');
  return errorResponse(res, 500, 'LESSON_CHANGE_ERROR', 'Failed to update lesson');
}

function lessonChange(cancel) {
  return async (req, res) => {
    const slotId = req.params.id;
    const { starts_at: startsAt, instructor_id: instructorId, vehicle_id: vehicleId } = req.body || {};
    const start = startsAt === undefined ? null : bookingStart(startsAt);
    if (!positiveId(slotId) || (!cancel && (
      (startsAt !== undefined && !start) ||
      (instructorId !== undefined && !positiveId(instructorId)) ||
      (vehicleId !== undefined && !positiveId(vehicleId)) ||
      (startsAt === undefined && instructorId === undefined && vehicleId === undefined)
    ))) {
      return errorResponse(res, 400, 'INVALID_INPUT', 'Provide a valid lesson ID and valid move fields');
    }

    let client;
    const requestId = req.get('X-Request-Id') || randomUUID();
    res.setHeader('X-Request-Id', requestId);
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const { rows: [reference] } = await client.query(
        "SELECT enrollment_id FROM public.slots WHERE id=$1 AND kind='lesson'", [slotId]);
      if (!reference) throw changeError(404, 'NOT_FOUND', 'Lesson not found');

      // Match W5's lock order. Moving or releasing a reservation serializes with new bookings.
      const { rows: [enrollment] } = await client.query(
        LESSON_ENROLLMENT_QUERY + ' FOR UPDATE OF e', [reference.enrollment_id]);
      validateLessonChangeContext(enrollment, req.user);
      const { rows: [slot] } = await client.query(
        'SELECT ' + LESSON_SLOT_FIELDS + ' FROM public.slots WHERE id=$1 FOR UPDATE', [slotId]);
      if (!slot) throw changeError(404, 'NOT_FOUND', 'Lesson not found');

      let updated = slot;
      if (!(cancel && slot.status === 'cancelled')) {
        if (slot.status !== 'booked') {
          throw changeError(409, 'LESSON_UNAVAILABLE', 'Only booked lessons can be changed');
        }
        if (!cancel && enrollment.status !== 'active') {
          throw changeError(409, 'LESSON_UNAVAILABLE', 'Enrollment does not allow moving lessons');
        }

        await client.query(
          "SELECT set_config('fg.actor', $1, true), set_config('fg.request', $2, true)",
          [String(req.user.id), requestId],
        );

        if (cancel) {
          const result = await client.query(
            "UPDATE public.slots SET status='cancelled' WHERE id=$1 AND starts_at>clock_timestamp() RETURNING " +
            LESSON_SLOT_FIELDS, [slotId]);
          if (!result.rowCount) throw changeError(409, 'LESSON_STARTED', 'A lesson cannot be cancelled after it starts');
          updated = result.rows[0];
        } else {
          const nextStart = start ?? slot.starts_at;
          const nextEnd = start ? new Date(start.getTime() + enrollment.minutes * 60_000) : slot.ends_at;
          const nextInstructor = instructorId === undefined ? slot.instructor_id : Number(instructorId);
          const nextVehicle = vehicleId === undefined ? slot.vehicle_id : Number(vehicleId);
          const unchanged = nextStart.getTime() === slot.starts_at.getTime() &&
            nextInstructor === slot.instructor_id && nextVehicle === slot.vehicle_id;
          if (unchanged) {
            const { rows: [check] } = await client.query(
              "SELECT starts_at>=clock_timestamp()+interval '3 hours' AS can_move FROM public.slots WHERE id=$1", [slotId]);
            if (!check.can_move) throw changeError(409, 'MOVE_CUTOFF', 'Move requires at least three hours before the current start');
          } else {
            const result = await client.query(`
              UPDATE public.slots SET starts_at=$2, ends_at=$3, instructor_id=$4, vehicle_id=$5
              WHERE id=$1 AND starts_at>=clock_timestamp()+interval '3 hours'
                AND $2::timestamptz>clock_timestamp()
              RETURNING ${LESSON_SLOT_FIELDS}`, [slotId, nextStart, nextEnd, nextInstructor, nextVehicle]);
            if (!result.rowCount) {
              throw changeError(409, 'MOVE_CUTOFF', 'Move requires three hours before the current start and a future new start');
            }
            updated = result.rows[0];
          }
        }
      }
      const balance = await courseBalance(client, enrollment.id);
      await client.query('COMMIT');
      return res.json({ data: { slot: updated, balance } });
    } catch (error) {
      if (client) {
        try { await client.query('ROLLBACK'); } catch (rollbackError) {
          client.release(rollbackError);
          client = null;
        }
      }
      return changeFailure(res, error);
    } finally {
      if (client) client.release();
    }
  };
}

router.patch('/slots/:id', requireAuth, requireScheduler, lessonChange(false));
router.post('/slots/:id/cancel', requireAuth, requireScheduler, lessonChange(true));

const COMPLETABLE_KINDS = ['trial', 'lesson', 'extra', 'refresher', 'theory', 'simulator'];
const COMPLETION_FIELDS = LESSON_SLOT_FIELDS + ', taught_minutes, remarks';

function requireInstructor(req, res, next) {
  if (req.user.role !== 'instructor') {
    return errorResponse(res, 403, 'FORBIDDEN', 'Instructor access required');
  }
  return next();
}

router.get('/slots', requireAuth, requireInstructor, async (req, res) => {
  if (!validDate(req.query.date)) {
    return errorResponse(res, 400, 'INVALID_INPUT', 'Provide a valid date (YYYY-MM-DD)');
  }
  try {
    const { rows } = await pool.query(`
      SELECT s.id, s.kind, s.learner_id, l.full_name AS learner_name,
             s.vehicle_id, s.starts_at, s.ends_at, s.status, s.taught_minutes
      FROM public.slots s
      JOIN public.instructors i ON i.id=s.instructor_id
      JOIN public.learners l ON l.id=s.learner_id
      WHERE i.user_id=$1 AND s.kind=ANY($3::text[]) AND s.status IN ('booked', 'completed')
        AND s.starts_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Kolkata')
        AND s.starts_at < (($2::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata')
      ORDER BY s.starts_at, s.id`, [req.user.id, req.query.date, COMPLETABLE_KINDS]);
    return res.json({ data: rows });
  } catch (error) {
    console.error('Instructor lessons lookup failed:', error.code || 'INSTRUCTOR_LESSONS_ERROR');
    return errorResponse(res, 500, 'INSTRUCTOR_LESSONS_ERROR', 'Failed to load instructor lessons');
  }
});

function completionInput(body) {
  const { taught_minutes: taughtMinutes, remarks = null, skill_notes: skillNotes, driving_log: drivingLog } = body || {};
  if (!Number.isInteger(taughtMinutes) || taughtMinutes < 1 ||
      (remarks !== null && typeof remarks !== 'string') ||
      !Array.isArray(skillNotes) || !skillNotes.length) {
    return null;
  }

  const notes = [];
  const skills = new Set();
  for (const item of skillNotes) {
    const { skill, score, notes: details = null } = item || {};
    if (typeof skill !== 'string' || !skill.trim() || skills.has(skill.trim().toLowerCase()) ||
        !Number.isInteger(score) || score < 1 || score > 5 ||
        (details !== null && typeof details !== 'string')) return null;
    skills.add(skill.trim().toLowerCase());
    notes.push({ skill: skill.trim(), score, notes: details?.trim() || null });
  }

  let interval = null;
  if (drivingLog != null) {
    const startedAt = bookingStart(drivingLog.started_at);
    const endedAt = bookingStart(drivingLog.ended_at);
    if (!startedAt || !endedAt || endedAt <= startedAt) return null;
    interval = { startedAt, endedAt };
  }
  return { taughtMinutes, remarks: remarks?.trim() || null, notes, interval };
}

function validateCompletion(slot, input) {
  if (slot.status !== 'booked' || !slot.has_ended) {
    throw changeError(409, 'LESSON_UNAVAILABLE', 'Only booked lessons that have ended can be completed');
  }
  if (input.taughtMinutes * 60_000 > slot.ends_at - slot.starts_at) {
    throw changeError(422, 'INVALID_TAUGHT_MINUTES', 'Taught minutes exceed the scheduled duration');
  }
  const interval = input.interval;
  if (Boolean(slot.vehicle_id) !== Boolean(interval) || (interval &&
      (interval.startedAt < slot.starts_at || interval.endedAt > slot.ends_at ||
       interval.endedAt - interval.startedAt > input.taughtMinutes * 60_000))) {
    throw changeError(422, 'INVALID_DRIVING_INTERVAL',
      'Provide the actual driving interval within the vehicle lesson and taught minutes');
  }
}

router.post('/slots/:id/complete', requireAuth, requireInstructor, async (req, res) => {
  const input = completionInput(req.body);
  if (!positiveId(req.params.id) || !input) {
    return errorResponse(res, 400, 'INVALID_INPUT',
      'Provide a lesson ID, positive taught minutes, distinct skills scored 1 to 5, and valid driving timestamps when applicable');
  }

  const requestId = req.get('X-Request-Id') || randomUUID();
  res.setHeader('X-Request-Id', requestId);
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const { rows: [reference] } = await client.query(`
      SELECT s.enrollment_id FROM public.slots s
      JOIN public.instructors i ON i.id=s.instructor_id
      WHERE s.id=$1 AND i.user_id=$2 AND s.kind=ANY($3::text[])`, [req.params.id, req.user.id, COMPLETABLE_KINDS]);
    if (!reference) throw changeError(404, 'NOT_FOUND', 'Assigned lesson not found');
    if (reference.enrollment_id !== null) {
      await client.query('SELECT id FROM public.enrollments WHERE id=$1 FOR UPDATE', [reference.enrollment_id]);
    }

    const { rows: [slot] } = await client.query(`
      SELECT ${LESSON_SLOT_FIELDS.split(',').map(field => 's.' + field.trim()).join(', ')}, s.ends_at<=clock_timestamp() AS has_ended
      FROM public.slots s
      JOIN public.instructors i ON i.id=s.instructor_id
      WHERE s.id=$1 AND i.user_id=$2
      FOR UPDATE OF s`, [req.params.id, req.user.id]);
    if (!slot) throw changeError(404, 'NOT_FOUND', 'Assigned lesson not found');
    validateCompletion(slot, input);

    await client.query("SELECT set_config('fg.actor', $1, true), set_config('fg.request', $2, true)",
      [String(req.user.id), requestId]);
    const { rows: [completed] } = await client.query(`
      UPDATE public.slots SET status='completed', taught_minutes=$2, remarks=$3
      WHERE id=$1 RETURNING ${COMPLETION_FIELDS}`, [slot.id, input.taughtMinutes, input.remarks]);

    await client.query(`
      INSERT INTO public.skill_notes (slot_id, skill, score, notes)
      SELECT $1, n.skill, n.score, n.notes
      FROM jsonb_to_recordset($2::jsonb) AS n(skill text, score int, notes text)`, [slot.id, JSON.stringify(input.notes)]);

    let drivingLog = null;
    if (input.interval) {
      const { rows: [log] } = await client.query(`
        INSERT INTO public.driving_log (vehicle_id, slot_id, learner_id, started_at, ended_at)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING id, vehicle_id, slot_id, learner_id, started_at, ended_at`,
      [slot.vehicle_id, slot.id, slot.learner_id, input.interval.startedAt, input.interval.endedAt]);
      drivingLog = log;
    }

    const balance = slot.enrollment_id === null ? null : await courseBalance(client, slot.enrollment_id);
    await client.query('COMMIT');
    return res.json({ data: { slot: completed, skill_notes: input.notes, driving_log: drivingLog, balance } });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        client.release(rollbackError);
        client = null;
      }
    }
    if (error.code === '23P01') {
      return errorResponse(res, 409, 'DRIVING_LOG_CONFLICT', 'A driving log overlaps this driving interval');
    }
    return changeFailure(res, error);
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
