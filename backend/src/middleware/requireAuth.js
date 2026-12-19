const jwt = require('jsonwebtoken');
const pool = require('../db/db.cjs');

const FIND_ACTIVE_USER_QUERY = `
SELECT id, full_name, phone, role, active
FROM public.users
WHERE id = $1
LIMIT 1;
`;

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
    payload = jwt.verify(token, jwtSecret);
  } catch {
    return res.status(401).json(UNAUTHORIZED);
  }

  if (!payload || payload.sub === undefined || payload.sub === null || payload.sub === '') {
    return res.status(401).json(UNAUTHORIZED);
  }

  try {
    const { rows } = await pool.query(FIND_ACTIVE_USER_QUERY, [payload.sub]);
    const user = rows[0];

    if (!user || !user.active) {
      return res.status(401).json(UNAUTHORIZED);
    }

    req.user = {
      id: user.id,
      full_name: user.full_name,
      phone: user.phone,
      role: user.role,
    };

    return next();
  } catch (err) {
    if (err && err.code === '22P02') {
      return res.status(401).json(UNAUTHORIZED);
    }
    console.error('Auth lookup failed:', (err && err.code) || 'AUTH_ERROR');
    return res.status(500).json({ error: { message: 'Failed to verify authentication' } });
  }
}

module.exports = requireAuth;

