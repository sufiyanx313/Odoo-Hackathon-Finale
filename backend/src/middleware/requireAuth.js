const { verifySession } = require('../security/sessions');
const { readForAuth, isConnectionError, profileBySession, publicProfile } = require('../db/auth-read.cjs');

const UNAUTHORIZED = { error: { message: 'Authentication required' } };

async function requireAuth(req, res, next) {
  const payload = verifySession(req.headers.authorization);
  if (!payload) return res.status(401).json(UNAUTHORIZED);

  try {
    const { rows } = await readForAuth(profileBySession, [payload.sub, payload.jti]);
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

