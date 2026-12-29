const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const pool = require('../db/db.cjs');

const lifetimeSeconds = 86400;
const claims = { issuer: 'firstgear', audience: 'firstgear-api' };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function createSession(user) {
  const id = randomUUID();
  const token = jwt.sign({ sub: user.id, role: user.role }, process.env.JWT_SECRET, {
    ...claims, algorithm: 'HS256', jwtid: id, expiresIn: lifetimeSeconds,
  });
  // A reset that wins the user lock invalidates the password that login just checked.
  const result = await pool.query(`
    WITH account AS (
      SELECT id FROM public.users WHERE id=$1 AND active AND password_hash=$2 FOR UPDATE
    )
    INSERT INTO public.auth_sessions(id,user_id,expires_at)
    SELECT $3,id,now()+make_interval(secs=>$4) FROM account`,
  [user.id, user.password_hash, id, lifetimeSeconds]);
  return result.rowCount ? token : null;
}

function verifySession(authorization) {
  const token = /^Bearer (\S+)$/i.exec(authorization || '')?.[1];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET, { ...claims, algorithms: ['HS256'] });
    if (!uuid.test(payload.jti || '') || !Number.isSafeInteger(payload.exp) ||
        !['number', 'string'].includes(typeof payload.sub) ||
        !/^[1-9]\d{0,9}$/.test(payload.sub) || Number(payload.sub) > 2147483647) return null;
    return payload;
  } catch {
    return null;
  }
}

module.exports = { createSession, verifySession, lifetimeSeconds, uuid };
