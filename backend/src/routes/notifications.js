const express = require('express');
const pool = require('../db/db.cjs');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();

router.get('/notifications/mine', requireAuth, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const { rows } = await pool.query(`
    SELECT id,slot_id,kind,body,sent_at FROM public.notifications
    WHERE recipient_id=$1 AND status='sent'
    ORDER BY sent_at DESC,id DESC LIMIT 100`, [req.user.id]);
  return res.json({ data: rows });
});

router.get('/alerts/due', requireAuth, async (req, res) => {
  if (!['office','owner'].includes(req.user.role)) {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Office or owner access required' } });
  }
  res.set('Cache-Control', 'private, no-store');

  const { rows } = await pool.query(`
    SELECT task,ref,due_on::text,due_on-(now() AT TIME ZONE 'Asia/Kolkata')::date AS days_left
    FROM public.due_tasks
    WHERE due_on IS NOT NULL AND due_on<=(now() AT TIME ZONE 'Asia/Kolkata')::date+30
    ORDER BY due_on,task,ref LIMIT 100`);
  const { rows: support } = await pool.query(`
    SELECT n.id,n.slot_id,n.kind,n.status,n.body,n.send_at,n.sent_at,n.retries,
           CASE WHEN n.status='sent' THEN n.destination END AS contact,
           CASE WHEN n.status='failed' THEN 'delivery_failed' ELSE 'manual_follow_up' END AS reason
    FROM public.notifications n
    WHERE n.status='failed' OR (n.status='sent' AND n.recipient_id IS NULL AND n.destination IS NOT NULL)
    ORDER BY COALESCE(n.sent_at,n.send_at) DESC,n.id DESC LIMIT 100`);
  return res.json({ data: { due: rows, follow_up: support } });
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  console.error('Notification read failed:', error.code || error.name);
  return res.status(500).json({ error: { code: 'NOTIFICATION_ERROR', message: 'Unable to load notifications' } });
});

module.exports = router;
