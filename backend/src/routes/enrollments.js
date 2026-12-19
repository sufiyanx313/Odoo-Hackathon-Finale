const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const pool = require('../db/db.cjs');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
const uploadDir = path.resolve(__dirname, '../..', process.env.UPLOAD_DIR || 'uploads');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1, fieldSize: 64 },
}).single('file');
const requiredDocuments = ['id_proof', 'address_proof', 'photo'];
const gstRate = process.env.COURSE_GST_PCT || '18';

function staffOnly(req, res, next) {
  if (!['office', 'owner'].includes(req.user.role)) {
    return res.status(403).json({ error: { message: 'Office or owner access required' } });
  }
  next();
}

function validId(value) {
  return ['number', 'string'].includes(typeof value) &&
    /^[1-9]\d*$/.test(value) && Number(value) <= 2147483647;
}

function reject(status, code, message) {
  throw Object.assign(new Error(message), { status, code, enrollmentError: true });
}

async function transaction(req, res, work) {
  const requestId = req.get('X-Request-Id') || randomUUID();
  res.setHeader('X-Request-Id', requestId);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('fg.actor', $1, true), set_config('fg.request', $2, true)",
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

function fileFormat(buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'jpg';
  if (buffer.subarray(0, 5).toString() === '%PDF-') return 'pdf';
  return null;
}

router.post('/learners/:id/documents', requireAuth, staffOnly, upload, async (req, res) => {
  const { kind } = req.body || {};
  if (!validId(req.params.id) || ![...requiredDocuments, 'signed_form'].includes(kind) || !req.file) {
    reject(400, 'INVALID_DOCUMENT', 'Provide a learner ID, document kind and file');
  }
  const format = fileFormat(req.file.buffer);
  if (!format || (kind === 'photo' && format === 'pdf')) {
    reject(400, 'INVALID_FORMAT', 'Use JPEG or PNG for photos. Other documents also accept PDF.');
  }
  const storageKey = randomUUID() + '.' + format;
  const filename = path.join(uploadDir, storageKey);
  let written = false;
  try {
    const document = await transaction(req, res, async (client) => {
      const learner = await client.query('SELECT id FROM public.learners WHERE id=$1 FOR UPDATE', [req.params.id]);
      if (!learner.rowCount) reject(404, 'NOT_FOUND', 'Learner not found');
      await fs.mkdir(uploadDir, { recursive: true, mode: 0o700 });
      await fs.writeFile(filename, req.file.buffer, { flag: 'wx', mode: 0o600 });
      written = true;
      const { rows } = await client.query(`
        INSERT INTO public.documents (learner_id, kind, storage_key)
        VALUES ($1, $2, $3) RETURNING id, learner_id, kind, uploaded_at`,
      [req.params.id, kind, storageKey]);
      return rows[0];
    });
    res.status(201).json({ data: document });
  } catch (error) {
    if (written) {
      // An interrupted COMMIT can have succeeded. Keep the file if its status is uncertain.
      try {
        const stored = await pool.query('SELECT id FROM public.documents WHERE storage_key=$1', [storageKey]);
        if (!stored.rowCount) await fs.unlink(filename);
      } catch {
        console.error('Document cleanup needs review');
      }
    }
    throw error;
  }
});

router.get('/learners/:id/documents/:documentId', requireAuth, staffOnly, async (req, res) => {
  const { id, documentId } = req.params;
  if (![id, documentId].every(validId)) reject(400, 'INVALID_ID', 'Invalid learner or document ID');
  const { rows: [doc] } = await pool.query(
    'SELECT storage_key FROM public.documents WHERE learner_id=$1 AND id=$2', [id, documentId]);
  if (!doc || !/^[a-f0-9-]{36}\.(jpg|png|pdf)$/.test(doc.storage_key)) {
    reject(404, 'NOT_FOUND', 'Document unavailable');
  }
  res.set('Cache-Control', 'private, no-store');
  res.download(doc.storage_key, 'document' + path.extname(doc.storage_key), { root: uploadDir });
});

async function createBill(client, enrollment, course, fee) {
  const { rows: [invoice] } = await client.query(`
    WITH n AS (SELECT nextval('public.invoices_id_seq') AS id)
    INSERT INTO public.invoices (id, enrollment_id, bill_no)
    SELECT id, $1, 'FG-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || id
    FROM n RETURNING id`, [enrollment.id]);

  await client.query(`
    WITH price AS (
      SELECT $3::numeric AS gross, $4::numeric AS rate
    ), candidate AS (
      SELECT gross, rate, floor(gross * 10000 / (100 + rate)) / 100 AS lower_base
      FROM price
    ), taxable AS (
      SELECT gross, rate,
             CASE WHEN lower_base + 0.01 + round((lower_base + 0.01) * rate / 100, 2) <= gross
                  THEN lower_base + 0.01 ELSE lower_base END AS base
      FROM candidate
    ), invoice_lines AS (
      SELECT $2::text AS description, base, rate FROM taxable
      UNION ALL
      SELECT 'GST-inclusive rounding adjustment', gross - base - round(base * rate / 100, 2), 0
      FROM taxable WHERE gross > base + round(base * rate / 100, 2)
    )
    INSERT INTO public.invoice_items (invoice_id, category, description, base, gst_pct)
    SELECT $1, 'course', description, base, rate FROM invoice_lines`,
  [invoice.id, course.name, course.price, gstRate]);
  if (Number(fee) > 0) {
    await client.query(`
      INSERT INTO public.invoice_items (invoice_id, category, description, base, gst_pct)
      VALUES ($1, 'government', 'Government licence fee', $2, 0)`, [invoice.id, fee]);
  }
  const { rows } = await client.query('SELECT * FROM public.bills WHERE id=$1', [invoice.id]);
  return rows[0];
}

router.post('/enrollments', requireAuth, staffOnly, async (req, res) => {
  const { enquiry_id, course_id, signed_form_id, government_fee = '0' } = req.body || {};
  if (![enquiry_id, course_id, signed_form_id].every(validId) ||
      typeof government_fee !== 'string' || !/^\d{1,10}(\.\d{1,2})?$/.test(government_fee)) {
    reject(400, 'INVALID_INPUT', 'Provide enquiry_id, course_id, signed_form_id and optional decimal string government_fee');
  }

  const result = await transaction(req, res, async (client) => {
    const { rows: [enquiry] } = await client.query(`
      SELECT e.learner_id, e.lost_at, e.vehicle_type, l.licence_type
      FROM public.enquiries e JOIN public.learners l ON l.id=e.learner_id
      WHERE e.id=$1 FOR UPDATE OF e, l`, [enquiry_id]);
    if (!enquiry) reject(404, 'NOT_FOUND', 'Enquiry not found');
    if (enquiry.lost_at) reject(409, 'ENQUIRY_LOST', 'Enquiry is marked lost');
    const existing = await client.query('SELECT id FROM public.enrollments WHERE enquiry_id=$1', [enquiry_id]);
    if (existing.rowCount) reject(409, 'ALREADY_ENROLLED', 'Enquiry already enrolled');

    const { rows: [course] } = await client.query(`
      SELECT id, name, included, price, rto_support FROM public.courses
      WHERE id=$1 AND active AND vehicle_type=$2`, [course_id, enquiry.vehicle_type]);
    if (!course) reject(422, 'INVALID_COURSE', 'Select an active course for the enquiry vehicle');
    if (!course.rto_support && Number(government_fee) > 0) {
      reject(422, 'INVALID_FEE', 'Government fee requires a licence course');
    }
    const refresher = course.included === 0;
    if (refresher && enquiry.licence_type !== 'permanent') {
      reject(422, 'NOT_ELIGIBLE', 'A permanent licence is required');
    }

    const { rows: documents } = await client.query(`
      SELECT id, kind, storage_key, uploaded_at FROM public.documents
      WHERE learner_id=$1 AND (kind=ANY($2::text[]) OR (id=$3 AND kind='signed_form'))`,
    [enquiry.learner_id, requiredDocuments, signed_form_id]);
    const form = documents.find(doc => doc.kind === 'signed_form');
    if (!form || requiredDocuments.some(kind => !documents.some(doc => doc.kind === kind))) {
      reject(422, 'DOCUMENTS_REQUIRED', 'Provide ID proof, address proof, photo and this learner’s signed form');
    }
    const used = await client.query('SELECT id FROM public.enrollments WHERE signed_form_key=$1', [form.storage_key]);
    if (used.rowCount) reject(409, 'FORM_USED', 'A new signed form is required');

    const { rows: [enrollment] } = await client.query(`
      INSERT INTO public.enrollments (learner_id, course_id, enquiry_id, signed_form_key, signed_at)
      VALUES ($1, $2, $3, $4, $5) RETURNING id, learner_id, course_id, enquiry_id, joined_at, status`,
    [enquiry.learner_id, course.id, enquiry_id, form.storage_key, form.uploaded_at]);

    if (course.rto_support) {
      await client.query("INSERT INTO public.licence_cases (enrollment_id, stage) VALUES ($1, 'documents')", [enrollment.id]);
    }
    // Refresher billing is per taught slot, with no upfront package charge.
    const bill = refresher ? null : await createBill(client, enrollment, course, government_fee);
    return { enrollment, bill };
  });
  res.status(201).json({ data: result });
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.enrollmentError) {
    return res.status(error.status).json({ error: { code: error.code, message: error.message } });
  }
  if (error instanceof multer.MulterError) {
    return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: { message: error.message } });
  }
  if (error.code === 'ENOENT') return res.status(404).json({ error: { message: 'Document unavailable' } });
  console.error('Enrollment request failed:', error.code || 'UNKNOWN');
  return res.status(500).json({ error: { message: 'Enrollment request failed' } });
});

module.exports = router;
