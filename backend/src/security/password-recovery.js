const { createHash, createHmac, randomUUID } = require('node:crypto');
const pool = require('../db/db.cjs');
const { keyFor, increment } = require('./auth-limits');
const { validPassword, hashPassword } = require('../db/password.cjs');

const accepted = { data: { message: 'If this email is eligible, a reset link will be sent.' } };
const invalid = { error: { code: 'INVALID_RESET_TOKEN', message: 'This reset link is invalid or expired. Request a new link.' } };
const digest = token => createHash('sha256').update(token).digest();

function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

async function requestReset(req, res) {
  const email = normalizeEmail(req.body?.email);
  if (!email) return res.status(400).json({ error: { message: 'Enter a valid email address.' } });
  const key = keyFor('recovery-email', email);
  const { totalHits } = await increment(key, 30 * 60 * 1000);
  if (totalHits <= 3) {
    await pool.query(`
      INSERT INTO public.auth_reset_requests(id,user_id,email_key)
      VALUES ($1,(SELECT id FROM public.users WHERE lower(email)=$2 AND recovery_verified_email=$2 AND active),$3)`,
    [randomUUID(), email, key]);
  }
  res.status(202).json(accepted);
}

async function resetPassword(req, res) {
  const { token, password } = req.body || {};
  if (!validPassword(password) || password.length < 10) {
    return res.status(400).json({ error: { message: 'Use at least 10 characters and at most 72 UTF-8 bytes.' } });
  }
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return res.status(400).json(invalid);

  const hash = digest(token);
  const candidate = await pool.query(`
    SELECT user_id FROM public.auth_reset_requests
    WHERE token_hash=$1 AND closed_at IS NULL AND expires_at>now()`, [hash]);
  if (!candidate.rowCount) return res.status(400).json(invalid);

  const passwordHash = await hashPassword(password);
  const userId = candidate.rows[0].user_id;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [account] } = await client.query(`
      SELECT lower(email) AS email FROM public.users
      WHERE id=$1 AND active AND recovery_verified_email=lower(email) FOR UPDATE`, [userId]);
    if (!account || !(await client.query(`
      UPDATE public.auth_reset_requests SET closed_at=now()
      WHERE token_hash=$1 AND user_id=$2 AND email_key=$3 AND closed_at IS NULL AND expires_at>clock_timestamp()`,
    [hash, userId, keyFor('recovery-email', account.email)])).rowCount) {
      await client.query('ROLLBACK');
      return res.status(400).json(invalid);
    }
    await client.query("SELECT set_config('fg.actor',$1,true)", [String(userId)]);
    await client.query('UPDATE public.users SET password_hash=$2 WHERE id=$1', [userId, passwordHash]);
    await client.query('DELETE FROM public.auth_sessions WHERE user_id=$1', [userId]);
    await client.query('UPDATE public.auth_reset_requests SET closed_at=now() WHERE user_id=$1 AND closed_at IS NULL', [userId]);
    await client.query('COMMIT');
    res.json({ data: { reset: true } });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function deliverNext({ db = pool, send, secret, origin }) {
  // The claim is a lease. An interrupted send can be attempted again after two minutes.
  const { rows: [job] } = await db.query(`
    WITH next AS (
      SELECT id FROM public.auth_reset_requests
      WHERE delivered_at IS NULL AND closed_at IS NULL AND expires_at>now()
        AND next_attempt_at<=now() AND attempts<3
      ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE public.auth_reset_requests r
    SET attempts=r.attempts+1,next_attempt_at=now()+interval '2 minutes'
    FROM next WHERE r.id=next.id RETURNING r.id,r.user_id,r.email_key,r.attempts`);
  if (!job) return false;

  const { rows: [account] } = await db.query(`
    SELECT lower(email) AS email FROM public.users
    WHERE id=$1 AND active AND recovery_verified_email=lower(email)`, [job.user_id]);
  if (!account || job.email_key !== keyFor('recovery-email', account.email)) {
    await db.query('UPDATE public.auth_reset_requests SET closed_at=now() WHERE id=$1', [job.id]);
    return true;
  }

  // The deployment key and random job ID reproduce the same opaque token on retry.
  const token = createHmac('sha256', secret).update('firstgear:password-reset:' + job.id).digest('base64url');
  const saved = await db.query(`
    UPDATE public.auth_reset_requests SET token_hash=$2
    WHERE id=$1 AND closed_at IS NULL AND expires_at>now() AND (token_hash IS NULL OR token_hash=$2)`, [job.id, digest(token)]);
  if (!saved.rowCount) return true;

  const link = new URL('/reset-password', origin);
  link.hash = 'token=' + token;
  const result = await send({ email: account.email, link: link.href, id: job.id });
  if (result === 'sent') {
    await db.query('UPDATE public.auth_reset_requests SET delivered_at=now() WHERE id=$1', [job.id]);
  } else if (result === 'rejected') {
    await db.query('UPDATE public.auth_reset_requests SET closed_at=now() WHERE id=$1', [job.id]);
    console.warn('Password reset email rejected by provider');
  }
  // For uncertain delivery, preserve the digest even after the final attempt.
  // An accepted but unacknowledged email remains usable until it expires.
  return true;
}

async function sendRecoveryEmail({ email, link, id }) {
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + process.env.RESEND_API_KEY,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'firstgear-recovery/' + id,
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM, to: [email], subject: 'Reset your FirstGear password',
        text: 'Reset your FirstGear password using this link within 30 minutes of your request:\n' + link +
          '\n\nIf you did not request this, you can ignore this email.',
      }),
      signal: AbortSignal.timeout(8000),
    });
    await response.body?.cancel();
    if (response.ok) return 'sent';
    if (response.status === 429 || response.status >= 500 || response.status === 409) return 'retry';
    return 'rejected';
  } catch {
    return 'retry';
  }
}

function startRecoveryWorker() {
  const { APP_ORIGIN: origin, RESET_TOKEN_SECRET: secret, RESEND_API_KEY, EMAIL_FROM } = process.env;
  const deliveryEnabled = origin && secret && RESEND_API_KEY && EMAIL_FROM;
  let cleanAt = 0;
  async function tick() {
    try {
      if (deliveryEnabled) {
        for (let count = 0; count < 5 && await deliverNext({ send: sendRecoveryEmail, secret, origin }); count++) {
          // Drain a small batch before waiting again.
        }
      }
      if (Date.now() >= cleanAt) {
        await pool.query('DELETE FROM public.auth_limits WHERE expires_at<now()');
        await pool.query('DELETE FROM public.auth_sessions WHERE expires_at<now()');
        await pool.query("DELETE FROM public.auth_reset_requests WHERE expires_at<now()-interval '1 day'");
        cleanAt = Date.now() + 3600000;
      }
    } catch (error) {
      console.warn('Recovery worker failed this cycle:', error.code || error.name);
    } finally {
      setTimeout(tick, 10000).unref();
    }
  }
  void tick();
}

module.exports = { normalizeEmail, requestReset, resetPassword, deliverNext, startRecoveryWorker };
