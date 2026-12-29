require('./config.cjs');
const express = require('express');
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
app.use(require('./middleware/apiErrors'));

app.listen(port, process.env.API_HOST || '127.0.0.1', () => {
  require('./security/password-recovery').startRecoveryWorker();
  require('./worker/notifier').startNotifier();
  console.log(`FirstGear backend listening on port ${port}`);
});
