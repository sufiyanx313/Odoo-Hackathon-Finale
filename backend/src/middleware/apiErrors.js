module.exports = function apiErrors(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
    const status = error.type === 'entity.too.large' ? 413 : 400;
    return res.status(status).json({ error: { message: status === 413 ? 'Request body is too large' : 'Invalid JSON body' } });
  }
  console.error('API request failed:', error.code || error.name);
  res.status(503).json({ error: { message: 'School services are temporarily unavailable' } });
};
