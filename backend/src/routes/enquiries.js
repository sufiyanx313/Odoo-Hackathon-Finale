const crypto = require('crypto');
const express = require('express');
const pool = require('../db/db.cjs');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();

const STAFF_ROLES = new Set(['owner', 'office']);
const LEARNER_VIEW_ROLES = new Set(['owner', 'office', 'instructor']);
const ALLOWED_VEHICLE_TYPES = new Set(['car', 'scooter']);
const ALLOWED_SOURCES = new Set(['call', 'walk_in', 'whatsapp']);
const ISO_OFFSET_REGEX = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:0\d|1[0-5]):[0-5]\d)$/;
const POSITIVE_INT_REGEX = /^[1-9]\d*$/;

const FIND_LEARNERS_STAFF_QUERY = `
SELECT id, full_name, phone
FROM public.learners
WHERE strpos(phone, $1) > 0
   OR lower(left(full_name, length($1))) = lower($1)
ORDER BY id ASC
LIMIT 50;
`;

const FIND_LEARNERS_INSTRUCTOR_QUERY = `
SELECT id, full_name
FROM public.learners
WHERE lower(left(full_name, length($1))) = lower($1)
ORDER BY id ASC
LIMIT 50;
`;

const FULL_TIMELINE_QUERY = `
SELECT type, id, occurred_at, details
FROM (
  SELECT
    'enquiry'::text AS type,
    e.id,
    e.created_at AS occurred_at,
    jsonb_build_object(
      'source', e.source,
      'follow_up_at', e.follow_up_at,
      'lost_at', e.lost_at
    ) AS details
  FROM public.enquiries e
  WHERE e.learner_id = $1

  UNION ALL

  SELECT
    'trial'::text AS type,
    s.id,
    s.starts_at AS occurred_at,
    jsonb_build_object(
      'status', s.status,
      'starts_at', s.starts_at,
      'ends_at', s.ends_at,
      'result', s.result
    ) AS details
  FROM public.slots s
  WHERE s.learner_id = $1
    AND s.kind = 'trial'

  UNION ALL

  SELECT
    'lesson'::text AS type,
    s.id,
    COALESCE(s.ends_at, s.starts_at) AS occurred_at,
    jsonb_build_object(
      'status', s.status,
      'starts_at', s.starts_at,
      'ends_at', s.ends_at,
      'taught_minutes', s.taught_minutes,
      'result', s.result
    ) AS details
  FROM public.slots s
  WHERE s.learner_id = $1
    AND s.kind = 'lesson'
    AND s.status = 'completed'

  UNION ALL

  SELECT
    'enrollment'::text AS type,
    en.id,
    en.joined_at AS occurred_at,
    jsonb_build_object(
      'course_id', en.course_id,
      'status', en.status
    ) AS details
  FROM public.enrollments en
  WHERE en.learner_id = $1

  UNION ALL

  SELECT
    'licence'::text AS type,
    lt.id,
    lt.ll_issued::timestamptz AS occurred_at,
    jsonb_build_object(
      'milestone', 'll_issued',
      'stage', lt.stage,
      'application_ref', lt.application_ref,
      'll_number', lt.ll_number,
      'eligible_on', lt.eligible_on,
      'expires_on', lt.expires_on,
      'dl_number', lt.dl_number
    ) AS details
  FROM public.licence_tracker lt
  WHERE lt.learner_id = $1
    AND lt.ll_issued IS NOT NULL

  UNION ALL

  SELECT
    'licence'::text AS type,
    lt.id,
    lt.ll_test_at AS occurred_at,
    jsonb_build_object(
      'milestone', 'll_test_at',
      'stage', lt.stage,
      'application_ref', lt.application_ref,
      'll_number', lt.ll_number
    ) AS details
  FROM public.licence_tracker lt
  WHERE lt.learner_id = $1
    AND lt.ll_test_at IS NOT NULL

  UNION ALL

  SELECT
    'licence'::text AS type,
    lt.id,
    lt.next_test AS occurred_at,
    jsonb_build_object(
      'milestone', 'next_test',
      'stage', lt.stage,
      'days_left', lt.days_left,
      'dl_number', lt.dl_number
    ) AS details
  FROM public.licence_tracker lt
  WHERE lt.learner_id = $1
    AND lt.next_test IS NOT NULL

  UNION ALL

  SELECT
    'bill'::text AS type,
    b.id,
    b.issued_at AS occurred_at,
    jsonb_build_object(
      'bill_no', b.bill_no,
      'enrollment_id', b.enrollment_id,
      'due_on', b.due_on,
      'total', b.total,
      'paid', b.paid,
      'outstanding', b.outstanding
    ) AS details
  FROM public.bills b
  JOIN public.enrollments en ON en.id = b.enrollment_id
  WHERE en.learner_id = $1
) timeline
ORDER BY occurred_at DESC NULLS LAST, type ASC, id DESC;
`;

const TRAINING_TIMELINE_QUERY = `
SELECT type, id, occurred_at, details
FROM (
  SELECT
    'trial'::text AS type,
    s.id,
    s.starts_at AS occurred_at,
    jsonb_build_object(
      'status', s.status,
      'starts_at', s.starts_at,
      'ends_at', s.ends_at,
      'result', s.result
    ) AS details
  FROM public.slots s
  WHERE s.learner_id = $1
    AND s.kind = 'trial'

  UNION ALL

  SELECT
    'lesson'::text AS type,
    s.id,
    COALESCE(s.ends_at, s.starts_at) AS occurred_at,
    jsonb_build_object(
      'status', s.status,
      'starts_at', s.starts_at,
      'ends_at', s.ends_at,
      'taught_minutes', s.taught_minutes,
      'result', s.result
    ) AS details
  FROM public.slots s
  WHERE s.learner_id = $1
    AND s.kind = 'lesson'
    AND s.status = 'completed'
) timeline
ORDER BY occurred_at DESC NULLS LAST, type ASC, id DESC;
`;

const SET_AUDIT_CONTEXT_QUERY = `
SELECT
  set_config('fg.actor', $1, true),
  set_config('fg.request', $2, true);
`;

const FIND_COURSE_QUERY = `
SELECT id, vehicle_type, active
FROM public.courses
WHERE id = $1
LIMIT 1;
`;

const FIND_LEARNER_BY_ID_QUERY = `
SELECT id, full_name, phone
FROM public.learners
WHERE id = $1
LIMIT 1;
`;

const INSERT_LEARNER_QUERY = `
INSERT INTO public.learners (full_name, phone)
VALUES ($1, $2)
RETURNING id, full_name, phone;
`;

const INSERT_ENQUIRY_QUERY = `
INSERT INTO public.enquiries (
  learner_id,
  course_id,
  vehicle_type,
  source,
  contact_name,
  contact_phone,
  notes,
  follow_up_at
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
RETURNING id, learner_id, course_id, vehicle_type, source,
          contact_name, contact_phone, notes, follow_up_at, lost_at, created_at;
`;

const LIST_DUE_TODAY_QUERY = `
SELECT
  e.id,
  e.learner_id,
  l.full_name AS learner_name,
  l.phone AS learner_phone,
  e.course_id,
  e.vehicle_type,
  e.source,
  e.contact_name,
  e.contact_phone,
  e.notes,
  e.follow_up_at,
  e.lost_at,
  e.created_at
FROM public.enquiries e
JOIN public.learners l ON l.id = e.learner_id
WHERE e.lost_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.enrollments en WHERE en.enquiry_id = e.id)
  AND e.follow_up_at IS NOT NULL
  AND (e.follow_up_at AT TIME ZONE 'Asia/Kolkata')::date
      = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
ORDER BY e.follow_up_at ASC, e.id ASC;
`;

const MARK_LOST_QUERY = `
UPDATE public.enquiries
SET lost_at = NOW()
WHERE id = $1 AND lost_at IS NULL
RETURNING id, learner_id, course_id, vehicle_type, source,
          contact_name, contact_phone, notes, follow_up_at, lost_at, created_at;
`;

const FIND_ENQUIRY_BY_ID_QUERY = `
SELECT id, learner_id, course_id, vehicle_type, source,
       contact_name, contact_phone, notes, follow_up_at, lost_at, created_at
FROM public.enquiries
WHERE id = $1
LIMIT 1;
`;

function requireStaff(req, res, next) {
  if (!req.user || !STAFF_ROLES.has(req.user.role)) {
    return res.status(403).json({ error: { message: 'Owner or office access required' } });
  }
  return next();
}

function requireLearnerViewer(req, res, next) {
  if (!req.user || !LEARNER_VIEW_ROLES.has(req.user.role)) {
    return res.status(403).json({ error: { message: 'Access denied' } });
  }
  return next();
}

function getRequestId(req) {
  const header = req.headers['x-request-id'];
  if (typeof header === 'string' && header.trim()) {
    return header.trim().slice(0, 128);
  }
  return crypto.randomUUID();
}

function normalizeOptionalString(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function isValidFollowUpTimestamp(value) {
  if (typeof value !== 'string' || !ISO_OFFSET_REGEX.test(value) || value.startsWith('0000')) return false;
  const localDay = value.slice(0, 10);
  const day = new Date(localDay + 'T00:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === localDay &&
    Number.isFinite(Date.parse(value));
}

async function safeRollback(client) {
  try {
    await client.query('ROLLBACK');
  } catch {
    // Ignore rollback failure so the original error handling completes.
  }
}

router.use(['/learners', '/enquiries'], requireAuth);

// GET /api/v1/learners?search=<phone-or-name-prefix>
router.get('/learners', requireLearnerViewer, async (req, res) => {
  const rawSearch = req.query.search;
  if (typeof rawSearch !== 'string' || !rawSearch.trim()) {
    return res.status(400).json({ error: { message: 'search query parameter is required' } });
  }

  const search = rawSearch.trim();
  const query = STAFF_ROLES.has(req.user.role)
    ? FIND_LEARNERS_STAFF_QUERY
    : FIND_LEARNERS_INSTRUCTOR_QUERY;

  try {
    const { rows } = await pool.query(query, [search]);
    return res.status(200).json({ data: rows });
  } catch (err) {
    console.error('Failed to search learners:', (err && err.code) || 'LEARNER_SEARCH_ERROR');
    return res.status(500).json({ error: { message: 'Failed to search learners' } });
  }
});

// GET /api/v1/learners/:id/timeline
// Parent discovery is scoped to the authenticated guardian account.
router.get('/learners/linked', async (req, res) => {
  if (req.user.role !== 'parent') {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Parent access required' } });
  }
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const { rows } = await pool.query(`
      SELECT l.id AS learner_id, l.full_name, g.relation
      FROM public.guardians g JOIN public.learners l ON l.id=g.learner_id
      WHERE g.user_id=$1
      ORDER BY l.full_name, l.id`, [req.user.id]);
    return res.json({ data: rows });
  } catch (error) {
    console.error('Linked learner lookup failed:', error.code || 'LINKED_LEARNERS_ERROR');
    return res.status(500).json({ error: { code: 'LINKED_LEARNERS_ERROR', message: 'Failed to load linked learners' } });
  }
});

router.get('/learners/:id/timeline', requireLearnerViewer, async (req, res) => {
  const rawId = req.params.id;
  if (!POSITIVE_INT_REGEX.test(rawId)) {
    return res.status(400).json({ error: { message: 'Learner ID must be a positive integer' } });
  }

  const learnerId = Number(rawId);
  const timelineQuery = STAFF_ROLES.has(req.user.role)
    ? FULL_TIMELINE_QUERY
    : TRAINING_TIMELINE_QUERY;

  try {
    const learnerRes = await pool.query('SELECT id FROM public.learners WHERE id = $1 LIMIT 1;', [
      learnerId,
    ]);
    if (learnerRes.rowCount === 0) {
      return res.status(404).json({ error: { message: 'Learner not found' } });
    }

    const { rows } = await pool.query(timelineQuery, [learnerId]);
    return res.status(200).json({ data: rows });
  } catch (err) {
    console.error('Failed to load learner timeline:', (err && err.code) || 'TIMELINE_ERROR');
    return res.status(500).json({ error: { message: 'Failed to load learner timeline' } });
  }
});

// POST /api/v1/enquiries (owner/office only)
router.post('/enquiries', requireStaff, async (req, res) => {
  const body = req.body || {};
  const {
    learner_id: learnerId,
    learner,
    course_id: courseId,
    vehicle_type: vehicleType,
    source,
    contact_name: rawContactName,
    contact_phone: rawContactPhone,
    notes: rawNotes,
    follow_up_at: rawFollowUpAt,
  } = body;

  const hasLearnerId = learnerId !== undefined && learnerId !== null && learnerId !== '';
  const hasNewLearner = learner !== undefined && learner !== null;

  if (hasLearnerId && hasNewLearner) {
    return res.status(400).json({
      error: { message: 'Provide either learner_id or learner details, not both' },
    });
  }

  if (!hasLearnerId && !hasNewLearner) {
    return res.status(400).json({
      error: { message: 'Either learner_id or learner { full_name, phone } is required' },
    });
  }

  let newLearnerName = null;
  let newLearnerPhone = null;
  if (hasNewLearner) {
    if (
      typeof learner !== 'object' ||
      typeof learner.full_name !== 'string' ||
      !learner.full_name.trim() ||
      typeof learner.phone !== 'string' ||
      !learner.phone.trim()
    ) {
      return res.status(400).json({
        error: { message: 'learner.full_name and learner.phone are required' },
      });
    }
    newLearnerName = learner.full_name.trim();
    newLearnerPhone = learner.phone.trim();
  }

  if (typeof vehicleType !== 'string' || !ALLOWED_VEHICLE_TYPES.has(vehicleType)) {
    return res.status(400).json({
      error: { message: 'vehicle_type must be car or scooter' },
    });
  }

  if (typeof source !== 'string' || !ALLOWED_SOURCES.has(source)) {
    return res.status(400).json({
      error: { message: 'source must be call, walk_in, or whatsapp' },
    });
  }

  const contactName = normalizeOptionalString(rawContactName);
  const contactPhone = normalizeOptionalString(rawContactPhone);
  const notes = normalizeOptionalString(rawNotes);

  if (contactName === undefined || contactPhone === undefined || notes === undefined) {
    return res.status(400).json({
      error: { message: 'contact_name, contact_phone, and notes must be strings' },
    });
  }

  let followUpAt = null;
  if (rawFollowUpAt !== undefined && rawFollowUpAt !== null && rawFollowUpAt !== '') {
    if (!isValidFollowUpTimestamp(rawFollowUpAt)) {
      return res.status(400).json({
        error: { message: 'follow_up_at must be a valid ISO timestamp with an explicit offset' },
      });
    }
    followUpAt = rawFollowUpAt;
  }

  const hasCourseId = courseId !== undefined && courseId !== null && courseId !== '';
  const requestId = getRequestId(req);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query(SET_AUDIT_CONTEXT_QUERY, [String(req.user.id), requestId]);

    if (hasCourseId) {
      const courseRes = await client.query(FIND_COURSE_QUERY, [courseId]);
      const course = courseRes.rows[0];
      if (!course) {
        await safeRollback(client);
        return res.status(400).json({ error: { message: 'Selected course was not found' } });
      }
      if (!course.active) {
        await safeRollback(client);
        return res.status(400).json({ error: { message: 'Selected course is not active' } });
      }
      if (course.vehicle_type !== vehicleType) {
        await safeRollback(client);
        return res.status(400).json({
          error: { message: 'Selected course does not match vehicle_type' },
        });
      }
    }

    let resolvedLearner;
    if (hasLearnerId) {
      const learnerRes = await client.query(FIND_LEARNER_BY_ID_QUERY, [learnerId]);
      resolvedLearner = learnerRes.rows[0];
      if (!resolvedLearner) {
        await safeRollback(client);
        return res.status(404).json({ error: { message: 'Learner not found' } });
      }
    } else {
      const insertLearnerRes = await client.query(INSERT_LEARNER_QUERY, [
        newLearnerName,
        newLearnerPhone,
      ]);
      resolvedLearner = insertLearnerRes.rows[0];
    }

    const enquiryRes = await client.query(INSERT_ENQUIRY_QUERY, [
      resolvedLearner.id,
      hasCourseId ? courseId : null,
      vehicleType,
      source,
      contactName,
      contactPhone,
      notes,
      followUpAt,
    ]);

    await client.query('COMMIT');
    res.setHeader('X-Request-Id', requestId);
    return res.status(201).json({
      data: {
        ...enquiryRes.rows[0],
        learner: resolvedLearner,
      },
    });
  } catch (err) {
    await safeRollback(client);
    if (err && (err.code === '22P02' || err.code === '23503' || err.code === '23514')) {
      return res.status(400).json({ error: { message: 'Invalid enquiry input' } });
    }
    console.error('Failed to create enquiry:', (err && err.code) || 'ENQUIRY_CREATE_ERROR');
    return res.status(500).json({ error: { message: 'Failed to create enquiry' } });
  } finally {
    client.release();
  }
});

// GET /api/v1/enquiries?due=today (owner/office only)
router.get('/enquiries', requireStaff, async (req, res) => {
  if (req.query.due !== 'today') {
    return res.status(400).json({ error: { message: 'Query parameter due=today is required' } });
  }

  try {
    const { rows } = await pool.query(LIST_DUE_TODAY_QUERY);
    return res.status(200).json({ data: rows });
  } catch (err) {
    console.error('Failed to list enquiries:', (err && err.code) || 'ENQUIRY_LIST_ERROR');
    return res.status(500).json({ error: { message: 'Failed to load enquiries' } });
  }
});

// PATCH /api/v1/enquiries/:id/lost (owner/office only)
router.patch('/enquiries/:id/lost', requireStaff, async (req, res) => {
  const enquiryId = req.params.id;
  const requestId = getRequestId(req);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query(SET_AUDIT_CONTEXT_QUERY, [String(req.user.id), requestId]);

    await client.query('SELECT id FROM public.enquiries WHERE id=$1 FOR UPDATE', [enquiryId]);
    const converted = await client.query('SELECT id FROM public.enrollments WHERE enquiry_id=$1', [enquiryId]);
    if (converted.rowCount) {
      await safeRollback(client);
      return res.status(409).json({ error: { code: 'ALREADY_ENROLLED', message: 'Enquiry already enrolled' } });
    }
    const updateRes = await client.query(MARK_LOST_QUERY, [enquiryId]);
    if (updateRes.rowCount === 1) {
      await client.query('COMMIT');
      res.setHeader('X-Request-Id', requestId);
      return res.status(200).json({ data: updateRes.rows[0] });
    }

    const existingRes = await client.query(FIND_ENQUIRY_BY_ID_QUERY, [enquiryId]);
    if (existingRes.rowCount === 0) {
      await safeRollback(client);
      return res.status(404).json({ error: { message: 'Enquiry not found' } });
    }

    await client.query('COMMIT');
    res.setHeader('X-Request-Id', requestId);
    return res.status(200).json({ data: existingRes.rows[0] });
  } catch (err) {
    await safeRollback(client);
    if (err && err.code === '22P02') {
      return res.status(400).json({ error: { message: 'Invalid enquiry ID' } });
    }
    console.error('Failed to mark enquiry lost:', (err && err.code) || 'ENQUIRY_LOST_ERROR');
    return res.status(500).json({ error: { message: 'Failed to mark enquiry as lost' } });
  } finally {
    client.release();
  }
});


// Keep the access check and progress reads in the same database snapshot.
const LEARNER_PROGRESS_QUERY = `
WITH target AS (
  SELECT id, user_id, full_name FROM public.learners WHERE id=$1
), allowed AS (
  SELECT id, full_name FROM target
  WHERE $2::text IN ('owner', 'office', 'instructor')
     OR ($2='learner' AND user_id=$3)
     OR ($2='parent' AND EXISTS (
       SELECT 1 FROM public.guardians g WHERE g.learner_id=target.id AND g.user_id=$3
     ))
)
SELECT a.id AS learner_id, a.full_name,
       COALESCE((
         SELECT jsonb_agg(jsonb_build_object(
           'slot_id', s.id, 'kind', s.kind, 'starts_at', s.starts_at,
           'ends_at', s.ends_at, 'taught_minutes', s.taught_minutes,
           'instructor_name', u.full_name, 'remarks', s.remarks,
           'skill_notes', COALESCE((
             SELECT jsonb_agg(jsonb_build_object('skill', n.skill, 'score', n.score, 'notes', n.notes)
                              ORDER BY n.skill)
             FROM public.skill_notes n WHERE n.slot_id=s.id
           ), '[]'::jsonb)
         ) ORDER BY s.ends_at DESC, s.id DESC)
         FROM public.slots s
         LEFT JOIN public.instructors i ON i.id=s.instructor_id
         LEFT JOIN public.users u ON u.id=i.user_id
         WHERE s.learner_id=a.id AND s.status='completed'
           AND s.kind IN ('trial', 'lesson', 'extra', 'refresher', 'theory', 'simulator')
       ), '[]'::jsonb) AS lessons,
       COALESCE((
         SELECT jsonb_agg(jsonb_build_object(
           'enrollment_id', e.id, 'course_name', c.name, 'status', e.status,
           'included', b.included, 'completed', b.completed,
           'late_cancelled', b.late_cancelled, 'reserved', b.reserved,
           'remaining', b.remaining, 'bookable', b.bookable
         ) ORDER BY e.joined_at DESC, e.id DESC)
         FROM public.enrollments e
         JOIN public.courses c ON c.id=e.course_id
         JOIN public.course_balance b ON b.enrollment_id=e.id
         WHERE e.learner_id=a.id
       ), '[]'::jsonb) AS course_balances,
       (
         SELECT jsonb_build_object('attempt_id', r.attempt_id, 'correct', r.correct,
                                   'total', r.total, 'ready', r.ready)
         FROM public.readiness r WHERE r.learner_id=a.id AND r.attempt_id IS NOT NULL
       ) AS readiness
FROM allowed a`;

const PROGRESS_ROLES = new Set(['owner', 'office', 'instructor', 'learner', 'parent']);

router.get('/learners/:id/progress', async (req, res) => {
  const learnerId = req.params.id;
  const { id: actorId, role } = req.user;
  if (!PROGRESS_ROLES.has(role)) {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Progress access denied' } });
  }
  if (!POSITIVE_INT_REGEX.test(learnerId) || Number(learnerId) > 2147483647) {
    return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Invalid learner ID' } });
  }
  try {
    const { rows: [progress] } = await pool.query(LEARNER_PROGRESS_QUERY, [learnerId, role, actorId]);
    if (!progress) {
      if (role === 'parent' || role === 'learner') {
        return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Progress access denied' } });
      }
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Learner not found' } });
    }
    return res.json({ data: progress });
  } catch (error) {
    console.error('Learner progress lookup failed:', error.code || 'PROGRESS_ERROR');
    return res.status(500).json({ error: { code: 'PROGRESS_ERROR', message: 'Failed to load learner progress' } });
  }
});

module.exports = router;
