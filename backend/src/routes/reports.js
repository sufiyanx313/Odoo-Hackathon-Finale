const express = require('express');
const pool = require('../db/db.cjs');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
const istCalendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});

const reports = {
  billed: {
    columns: ['name', 'category', 'base', 'tax'],
    sql: `SELECT c.name,t.category,sum(t.base) AS base,sum(t.gst) AS tax
      FROM public.invoice_items t JOIN public.invoices b ON b.id=t.invoice_id
      JOIN public.enrollments e ON e.id=b.enrollment_id JOIN public.courses c ON c.id=e.course_id
      WHERE b.issued_at >= $1 AND b.issued_at < $2
      GROUP BY c.name,t.category ORDER BY c.name,t.category`,
  },
  receipts: {
    columns: ['name', 'method', 'collected_including_tax_and_govt'],
    sql: `SELECT c.name,p.method,sum(p.amount) AS collected_including_tax_and_govt
      FROM public.payments p JOIN public.invoices b ON b.id=p.invoice_id
      JOIN public.enrollments e ON e.id=b.enrollment_id JOIN public.courses c ON c.id=e.course_id
      WHERE p.paid_at >= $1 AND p.paid_at < $2
      GROUP BY c.name,p.method ORDER BY c.name,p.method`,
  },
  dues: {
    columns: ['learner_id', 'learner_name', 'bill_no', 'due_on', 'total', 'paid', 'outstanding'],
    sql: `SELECT e.learner_id,l.full_name AS learner_name,b.bill_no,b.due_on::text,b.total,b.paid,b.outstanding
      FROM public.bills b JOIN public.enrollments e ON e.id=b.enrollment_id
      JOIN public.learners l ON l.id=e.learner_id
      WHERE b.outstanding>0 AND b.issued_at >= $1 AND b.issued_at < $2
      ORDER BY b.due_on NULLS LAST,b.id`,
  },
  fleet: {
    columns: ['label', 'logged_cost', 'breakdowns'],
    sql: `SELECT v.label,coalesce(sum(f.amount),0) AS logged_cost,
        count(f.id) FILTER(WHERE f.kind='breakdown') AS breakdowns
      FROM public.vehicles v LEFT JOIN public.vehicle_events f
        ON f.vehicle_id=v.id AND f.occurred_at >= $1 AND f.occurred_at < $2
      GROUP BY v.id ORDER BY breakdowns DESC,v.label,v.id`,
  },
  payroll: {
    columns: ['instructor_id', 'instructor_name', 'minutes', 'payable'],
    sql: `SELECT d.instructor_id,u.full_name AS instructor_name,
        sum(d.taught_minutes) AS minutes,sum(d.payable) AS payable
      FROM public.instructor_dues d JOIN public.instructors i ON i.id=d.instructor_id
      JOIN public.users u ON u.id=i.user_id
      WHERE d.starts_at >= $1 AND d.starts_at < $2
      GROUP BY d.instructor_id,u.full_name ORDER BY u.full_name,d.instructor_id`,
  },
  conversion: {
    columns: ['source', 'enquiries', 'joined', 'conversion_pct'],
    sql: `SELECT q.source,count(*) AS enquiries,count(e.id) AS joined,
        round(100.0*count(e.id)/count(*),2) AS conversion_pct
      FROM public.enquiries q LEFT JOIN public.enrollments e ON e.enquiry_id=q.id
      WHERE q.created_at >= $1 AND q.created_at < $2
      GROUP BY q.source ORDER BY q.source`,
  },
  firstPass: {
    columns: ['first_tests', 'passed', 'pct'],
    sql: `SELECT count(*) AS first_tests,count(*) FILTER(WHERE result='pass') AS passed,
        round(100.0*count(*) FILTER(WHERE result='pass')/nullif(count(*),0),2) AS pct
      FROM public.rto_attempts
      WHERE attempt_no=1 AND starts_at >= $1 AND starts_at < $2`,
  },
};

function ownerOnly(req, res, next) {
  if (req.user.role === 'owner') return next();
  return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Owner access required' } });
}

function validDate(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(value + 'T00:00:00Z');
  return Number.isFinite(day.valueOf()) && day.toISOString().slice(0, 10) === value;
}

function istDate(value) {
  const parts = Object.fromEntries(istCalendar.formatToParts(value).map(part => [part.type, part.value]));
  return [parts.year, parts.month, parts.day].join('-');
}

function reportRange(query) {
  const { from, to, period } = query;
  if (from !== undefined || to !== undefined) {
    if (period !== undefined || !validDate(from) || !validDate(to) || from > to) return null;
    return { from, to, period: null, timezone: 'Asia/Kolkata' };
  }

  const preset = period ?? 'today';
  if (!['today', 'week', 'month'].includes(preset)) return null;
  const today = istDate(new Date());
  let start = today;
  if (preset === 'month') start = today.slice(0, 8) + '01';
  if (preset === 'week') {
    const calendar = new Date(today + 'T00:00:00Z');
    calendar.setUTCDate(calendar.getUTCDate() - (calendar.getUTCDay() + 6) % 7);
    start = calendar.toISOString().slice(0, 10);
  }
  return { from: start, to: today, period: preset, timezone: 'Asia/Kolkata' };
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

router.get('/reports/:metric', requireAuth, ownerOnly, async (req, res) => {
  const { metric } = req.params;
  if (!Object.hasOwn(reports, metric)) {
    return res.status(404).json({ error: { code: 'REPORT_NOT_FOUND', message: 'Unknown report metric' } });
  }
  const { format = 'json' } = req.query;
  const range = reportRange(req.query);
  if (!range || !['json', 'csv'].includes(format)) {
    return res.status(400).json({ error: { code: 'INVALID_REPORT_FILTER', message: 'Provide a valid period or from/to dates and json or csv format' } });
  }
  res.set('Cache-Control', 'private, no-store');
  const report = reports[metric];
  const start = new Date(range.from + 'T00:00:00+05:30');
  const end = new Date(range.to + 'T00:00:00+05:30');
  end.setUTCDate(end.getUTCDate() + 1);
  const { rows } = await pool.query(report.sql, [start, end]);

  if (format === 'csv') {
    const fields = report.columns;
    const lines = [fields.join(','), ...rows.map(row => fields.map(field => csvCell(row[field])).join(','))];
    res.set('Content-Disposition', 'attachment; filename="' + metric + '-' + range.from + '-' + range.to + '.csv"');
    return res.type('text/csv').send(lines.join('\r\n') + '\r\n');
  }
  return res.json({ data: rows, meta: { metric, ...range } });
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  console.error('Owner report failed:', error.code || error.name);
  return res.status(500).json({ error: { code: 'REPORT_ERROR', message: 'Unable to load report' } });
});

module.exports = router;
