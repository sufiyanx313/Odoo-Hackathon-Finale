const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');

const database = process.env.FIRSTGEAR_AUTH_TEST_DATABASE_URL;

test('recovery survives leases, prevents reuse and revokes sessions', { skip: !database }, async t => {
  const url = new URL(database);
  assert.equal(url.hostname, '127.0.0.1');
  assert.match(url.pathname, /^\/firstgear_test_[a-z0-9_]+$/);
  process.env.DATABASE_URL = database;
  process.env.DATABASE_TRANSPORT = 'pg';
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  const origin = process.env.APP_ORIGIN = 'https://firstgear.example';
  process.env.TRUST_PROXY_HOPS = '1';
  const secret = randomBytes(32).toString('hex');

  const express = require('express');
  const pool = require('../src/db/db.cjs');
  t.after(() => pool.end());
  const { deliverNext } = require('../src/security/password-recovery');
  const password = 'First test password';
  const newPassword = 'Second test password';
  const hash = await require('../src/db/password.cjs').hashPassword(password);
  const phone = '9000009876';
  const email = 'recovery@example.test';
  const { rows: [user] } = await pool.query(`
    INSERT INTO users(full_name,phone,role,password_hash,email,recovery_verified_email)
    VALUES ('Test Learner',$1,'learner',$2,$3,$3) RETURNING id`, [phone, hash, email]);

  const app = express();
  require('../src/middleware/apiSecurity')(app);
  app.use(express.json());
  app.use('/api/v1', require('../src/routes/identity'));
  app.use(require('../src/middleware/apiErrors'));
  app.get('/test-ip', (req, res) => res.send(req.ip));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const address = await fetch(base + '/test-ip', { headers: { 'X-Forwarded-For': '192.0.2.1, 198.51.100.7' } });
  assert.equal(await address.text(), '198.51.100.7');

  const call = (path, body, headers) => fetch(base + '/api/v1/auth/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const signIn = async () => {
    const response = await call('login', { phone, password });
    assert.equal(response.status, 200);
    return (await response.json()).data.token;
  };
  const auth = token => ({ Authorization: 'Bearer ' + token });
  const signedOut = await signIn();
  assert.equal((await call('logout', {}, auth(signedOut))).status, 200);
  assert.equal((await call('me', undefined, auth(signedOut))).status, 401);
  const token = await signIn();
  assert.equal((await call('me', undefined, auth(token))).status, 200);
  const selector = { 'X-FirstGear-Session': require('node:crypto').randomUUID() };
  assert.equal((await call('login', { phone, password }, { ...selector, Origin: 'https://evil.example' })).status, 403);
  const browser = await call('login', { phone, password }, { ...selector, Origin: origin });
  assert.equal(browser.status, 200);
  assert.match(browser.headers.get('set-cookie'), /Path=\/api\/v1;[^]*HttpOnly; Secure; SameSite=Strict/);
  assert.equal(browser.headers.get('access-control-allow-origin'), null);
  assert.match(browser.headers.get('strict-transport-security'), /max-age=/);
  assert.equal((await call('logout', {}, { ...selector, Cookie: browser.headers.get('set-cookie').split(';')[0] })).status, 403);

  const ignored = await call('forgot-password', { email: 'unknown@example.test' });
  const accepted = await call('forgot-password', { email: email.toUpperCase() });
  assert.equal(ignored.status, 202);
  assert.equal(accepted.status, 202);
  assert.deepEqual(await ignored.json(), await accepted.json());
  const mails = [];
  const send = async message => { mails.push(message); return mails.length === 1 ? 'retry' : 'sent'; };
  assert.equal(await deliverNext({ send, secret, origin }), true);
  assert.equal(await deliverNext({ send, secret, origin }), true);
  assert.equal(await deliverNext({ send, secret, origin }), false);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].email, email);
  await pool.query('UPDATE auth_reset_requests SET next_attempt_at=now() WHERE id=$1', [mails[0].id]);
  assert.equal(await deliverNext({ send, secret, origin }), true);
  assert.deepEqual(mails[0], mails[1]);
  const link = new URL(mails[0].link);
  assert.equal(link.origin, origin);
  assert.equal(link.pathname, '/reset-password');
  assert.equal(link.search, '');
  const raw = new URLSearchParams(link.hash.slice(1)).get('token');
  const { rows: [row] } = await pool.query('SELECT token_hash FROM auth_reset_requests WHERE id=$1', [mails[0].id]);
  assert.deepEqual(row.token_hash, require('node:crypto').createHash('sha256').update(raw).digest());

  const replies = await Promise.all([1, 2].map(() => call('reset-password', { token: raw, password: newPassword })));
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 400]);
  assert.equal((await call('me', undefined, auth(token))).status, 401);
  assert.equal((await call('login', { phone, password })).status, 401);
  assert.equal((await call('login', { phone, password: newPassword })).status, 200);
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM auth_reset_requests WHERE user_id=$1 AND closed_at IS NULL', [user.id])).rows[0].count, 0);

  await call('forgot-password', { email });
  assert.equal(await deliverNext({ send, secret, origin }), true);
  const expired = new URLSearchParams(new URL(mails.at(-1).link).hash.slice(1)).get('token');
  await pool.query("UPDATE auth_reset_requests SET expires_at=now()-interval '1 second' WHERE id=$1", [mails.at(-1).id]);
  assert.equal((await call('reset-password', { token: expired, password })).status, 400);

  for (let attempt = 1; attempt <= 11; attempt++) {
    const response = await call('forgot-password', { email: 'rate-test@example.test' }, {
      'X-Forwarded-For': '192.0.2.' + attempt + ', 198.51.100.9',
    });
    assert.equal(response.status, attempt <= 10 ? 202 : 429);
  }
});
