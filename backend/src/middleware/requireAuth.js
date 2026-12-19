const jwt = require('jsonwebtoken');
const { readForAuth, isConnectionError, profileById, publicProfile } = require('../db/auth-read.cjs');

const UNAUTHORIZED = { error: { message: 'Authentication required' } };

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json(UNAUTHORIZED);
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json(UNAUTHORIZED);
  }

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    console.error('JWT_SECRET is not configured');
    return res.status(500).json({ error: { message: 'Authentication is not configured' } });
  }

  let payload;
  try {
    payload = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json(UNAUTHORIZED);
  }

  const subject = payload?.sub;
  if (!['number', 'string'].includes(typeof subject) ||
      !/^[1-9]\d*$/.test(subject) || Number(subject) > 2147483647) {
    return res.status(401).json(UNAUTHORIZED);
  }

  try {
    const { rows } = await readForAuth(profileById, [subject]);
    const user = rows[0];

    if (!user || !user.active) {
      return res.status(401).json(UNAUTHORIZED);
    }

    req.user = publicProfile(user);

    return next();
  } catch (err) {
    if (err && err.code === '22P02') {
      return res.status(401).json(UNAUTHORIZED);
    }
    if (isConnectionError(err)) {
      console.error('Auth database unavailable:', err.code || 'CONNECTION_INTERRUPTED');
      return res.status(503).json({ error: { code: 'AUTH_DB_UNAVAILABLE', message: 'Authentication is temporarily unavailable. Try again.' } });
    }
    console.error('Auth lookup failed:', err.code || err.name || 'AUTH_ERROR');
    return res.status(500).json({ error: { message: 'Failed to verify authentication' } });
  }
}

module.exports = requireAuth;

