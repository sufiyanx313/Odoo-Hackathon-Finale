require('../config.cjs');
const express = require('express');

const port = Number(process.env.IDENTITY_PORT) || 4001;
const identityRouter = require('../routes/identity');

const app = express();
const host = '127.0.0.1';

app.use(express.json());

app.get('/api/v1/health', (req, res) => {
  res.status(200).json({ data: { status: 'ok', service: 'identity' } });
});

app.use('/api/v1', identityRouter);

app.listen(port, host, () => {
  console.log(`FirstGear Identity service listening on http://${host}:${port}`);
});

