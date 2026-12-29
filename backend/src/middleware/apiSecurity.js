const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const { browserSession } = require('./browserSession');

function originAllowed(origin, expected) {
  if (expected) return origin === expected;
  // The Vite and disposable test servers use loopback origins on separate ports.
  return /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/.test(origin);
}

module.exports = function apiSecurity(app) {
  const expectedOrigin = process.env.APP_ORIGIN;
  const hops = process.env.TRUST_PROXY_HOPS;
  if (hops && !/^[01]$/.test(hops)) throw new Error('TRUST_PROXY_HOPS must be 0 or 1');
  if (hops === '1') app.set('trust proxy', 1);
  app.use(helmet({
    strictTransportSecurity: expectedOrigin?.startsWith('https:') ? undefined : false,
  }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const origin = req.get('Origin');
    if ((origin && !originAllowed(origin, expectedOrigin)) ||
        req.get('Sec-Fetch-Site') === 'cross-site' ||
        (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
          req.get('X-FirstGear-Session') && !origin)) {
      return res.status(403).json({ error: { code: 'INVALID_ORIGIN', message: 'Request origin is not allowed' } });
    }
    next();
  });
  app.use(browserSession);

  // Apply at the entry point so the identity service's loopback proxy
  // address is not used as the key for all clients.
  for (const [path, limit] of [['login', 15], ['signup', 8], ['forgot-password', 10], ['reset-password', 15]]) {
    const store = expectedOrigin ? require('../security/auth-limits').postgresStore(path) : undefined;
    app.post('/api/v1/auth/' + path, rateLimit({
      windowMs: 15 * 60 * 1000,
      limit,
      skipSuccessfulRequests: path === 'login',
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      ...(store && { store }),
      message: { error: { message: 'Too many attempts. Please try again later.' } },
    }));
  }
};
