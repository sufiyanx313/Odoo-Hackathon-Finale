const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');

module.exports = function apiSecurity(app) {
  app.use(require('./browserSession').browserSession);
  app.use(helmet({ strictTransportSecurity: false }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Apply at the entry point so the identity service's loopback proxy
  // address is not used as the key for all clients.
  for (const [path, limit] of [['login', 15], ['signup', 8]]) {
    app.post('/api/v1/auth/' + path, rateLimit({
      windowMs: 15 * 60 * 1000,
      limit,
      skipSuccessfulRequests: path === 'login',
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: { message: 'Too many attempts. Please try again later.' } },
    }));
  }
};
