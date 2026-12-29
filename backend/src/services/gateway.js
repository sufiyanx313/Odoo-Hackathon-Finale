const { randomUUID } = require('node:crypto');
const http = require('node:http');
require('../config.cjs');
const express = require('express');

const app = express();
require('../middleware/apiSecurity')(app);
const port = Number(process.env.GATEWAY_PORT) || 4000;
const identityPort = Number(process.env.IDENTITY_PORT) || 4001;
const erpPort = Number(process.env.ERP_PORT) || 4002;
const upstreamTimeoutMs = 30000;

const hopByHopHeaders = [
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
];

function forwardTo(upstreamPort, serviceName) {
  return (req, res) => {
    const requestId = req.get('X-Request-Id') || randomUUID();
    const headers = { 'x-request-id': requestId };
    for (const name of ['x-firstgear-session', 'authorization', 'content-type', 'content-length', 'content-encoding', 'idempotency-key']) {
      if (req.headers[name] !== undefined) {
        headers[name] = req.headers[name];
      }
    }
    if (req.headers['transfer-encoding']) {
      headers['transfer-encoding'] = 'chunked';
    }

    // A single request preserves the method, raw URL, and body without following redirects.
    const upstream = http.request({
      hostname: '127.0.0.1',
      port: upstreamPort,
      path: req.originalUrl,
      method: req.method,
      headers,
      agent: false,
      timeout: upstreamTimeoutMs,
    }, (response) => {
      const responseHeaders = { ...response.headers };
      const connectionHeaders = (responseHeaders.connection || '').toLowerCase().split(',');
      for (const name of [...hopByHopHeaders, ...connectionHeaders]) {
        delete responseHeaders[name.trim()];
      }
      responseHeaders['x-request-id'] ||= requestId;
      res.writeHead(response.statusCode, responseHeaders);
      response.on('error', () => res.destroy());
      response.pipe(res);
    });

    upstream.on('timeout', () => upstream.destroy(new Error('Upstream request timed out')));
    upstream.on('error', (error) => {
      if (res.destroyed) return;
      if (res.headersSent) {
        res.destroy();
        return;
      }
      console.error(`Gateway ${serviceName} upstream error:`, error.code || error.message);
      res.setHeader('X-Request-Id', requestId);
      res.status(502).json({
        error: { message: `${serviceName} service is unavailable`, service: serviceName },
      });
    });
    req.on('error', () => upstream.destroy());
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  };
}

app.get('/api/v1/health', (req, res) => {
  res.status(200).json({ data: { status: 'ok' } });
});

app.use(['/api/v1/auth', '/api/v1/users'], forwardTo(identityPort, 'identity'));
app.use('/api/v1/workspace', forwardTo(erpPort, 'erp'));
app.use(['/api/v1/courses', '/api/v1/learners', '/api/v1/enquiries', '/api/v1/availability', '/api/v1/slots', '/api/v1/enrollments', '/api/v1/quizzes', '/api/v1/attempts', '/api/v1/licence-cases', '/api/v1/tests', '/api/v1/reviews', '/api/v1/invoices', '/api/v1/payments', '/api/v1/vehicles', '/api/v1/vehicle-events', '/api/v1/fleet', '/api/v1/instructors', '/api/v1/notifications', '/api/v1/alerts', '/api/v1/payroll', '/api/v1/reports'], forwardTo(erpPort, 'erp'));
app.use('/api', (req, res) => res.status(404).json({ error: { message: 'API route not found' } }));
app.use(require('../middleware/apiErrors'));

app.listen(port, process.env.API_HOST || '127.0.0.1', () => {
  console.log(`FirstGear Gateway listening on port ${port}`);
});
