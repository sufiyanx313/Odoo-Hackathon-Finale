// A tab selects its own cookie with a custom header. Never authenticate a
// plain cross-site form or forward the browser's entire cookie jar to ERP.
function cookieName(req) {
  const id = req.get('X-FirstGear-Session');
  return /^[a-f0-9-]{36}$/.test(id || '') ? 'fg_' + id : null;
}

function browserSession(req, res, next) {
  const name = cookieName(req);
  if (name && !req.headers.authorization) {
    const pair = (req.headers.cookie || '').split(';').map(s => s.trim())
      .find(s => s.startsWith(name + '='));
    if (pair) req.headers.authorization = 'Bearer ' + pair.slice(name.length + 1);
  }
  next();
}

const options = {
  path: '/api/v1',
  httpOnly: true,
  sameSite: 'strict',
  secure: process.env.SESSION_COOKIE_SECURE !== 'false' ||
    !['127.0.0.1', 'localhost', '::1'].includes(process.env.API_HOST || '127.0.0.1') ||
    Boolean(process.env.RENDER),
};

module.exports = { browserSession, cookieName, options };
