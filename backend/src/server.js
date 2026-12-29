require('./config.cjs');
require('./security/deployment')();
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const pool = require('./db/db.cjs');
const identityRouter = require('./routes/identity');
const coursesRouter = require('./routes/courses');
const enquiriesRouter = require('./routes/enquiries');
const trialsRouter = require('./routes/trials');

const app = express();
require('./middleware/apiSecurity')(app);
const port = Number(process.env.PORT) || 3000;

app.use(express.json());

app.get('/api/v1/health', (req, res) => {
  res.status(200).json({ data: { status: 'ok' } });
});
app.get('/api/v1/ready', async (req, res) => {
  try {
    const { rowCount } = await pool.query({
      text: "SELECT 1 FROM public.schema_migrations WHERE version='18_auth_recovery'",
      query_timeout: 1500,
    });
    if (rowCount) return res.json({ data: { status: 'ready' } });
  } catch (error) {
    console.warn('Readiness check failed:', error.code || error.name);
  }
  res.status(503).json({ error: { message: 'School database is not ready' } });
});

app.use('/api/v1', identityRouter);
app.use('/api/v1', coursesRouter);
app.use('/api/v1/workspace', require('./m1/workspace.cjs'));
app.use('/api/v1', require('./routes/enrollments'));
app.use('/api/v1', require('./routes/billing'));
app.use('/api/v1', require('./routes/fleet'));
app.use('/api/v1', require('./routes/instructor-leave'));
app.use('/api/v1', require('./routes/notifications'));
app.use('/api/v1', require('./routes/payroll'));
app.use('/api/v1', require('./routes/reports'));
app.use('/api/v1', require('./routes/quizzes'));
app.use('/api/v1', require('./routes/licences'));
app.use('/api/v1', require('./routes/rto'));
app.use('/api/v1', enquiriesRouter);
app.use('/api/v1', trialsRouter);
app.use('/api', (req, res) => res.status(404).json({ error: { message: 'API route not found' } }));
if (process.env.SERVE_FRONTEND === 'true') {
  const dist = path.resolve(__dirname, '../../frontend/dist');
  const index = path.join(dist, 'index.html');
  if (!fs.existsSync(index)) throw new Error('Build the frontend before starting the web service');
  app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use('/assets', (req, res) => res.sendStatus(404));
  app.use(express.static(dist, { index: false }));
  app.get('/{*path}', (req, res, next) => {
    if (!req.accepts('html') || path.extname(req.path)) return next();
    res.set('Cache-Control', 'no-cache');
    res.sendFile(index);
  });
}
app.use(require('./middleware/apiErrors'));

app.listen(port, process.env.API_HOST || '127.0.0.1', () => {
  require('./security/password-recovery').startRecoveryWorker();
  require('./worker/notifier').startNotifier();
  console.log(`FirstGear backend listening on port ${port}`);
});
