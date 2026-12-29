const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const apiSecurity = require('../src/middleware/apiSecurity');

test('origin and selector checks protect browser mutations while bearer clients still work', async t => {
  const app = express();
  apiSecurity(app);
  app.post('/api/v1/change', (req, res) => res.json({ authorization: req.headers.authorization, ip: req.ip }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await require('node:events').once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/api/v1/change';
  const id = require('node:crypto').randomUUID();
  const session = { 'X-FirstGear-Session': id, Cookie: 'fg_' + id + '=test' };
  const post = headers => fetch(url, { method: 'POST', headers });

  assert.equal((await post({ ...session, Origin: 'https://untrusted.example' })).status, 403);
  assert.equal((await post({ ...session, Origin: 'null' })).status, 403);
  assert.equal((await post(session)).status, 403);
  assert.equal((await post({ ...session, Origin: 'http://localhost:5174', 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  const sameOrigin = await post({ ...session, Origin: 'http://localhost:5174' });
  assert.equal(sameOrigin.headers.get('access-control-allow-origin'), null);
  assert.equal((await sameOrigin.json()).authorization, 'Bearer test');
  assert.deepEqual(await (await post({
    Authorization: 'Bearer api-client', 'X-Forwarded-For': '192.0.2.1',
  })).json(), { authorization: 'Bearer api-client', ip: '127.0.0.1' });
});

test('API headers and independent authentication budgets', async t => {
  const app = express();
  apiSecurity(app);
  app.post('/api/v1/auth/login', (req, res) => res.sendStatus(req.query.ok ? 200 : 401));
  app.post('/api/v1/auth/signup', (req, res) => res.sendStatus(201));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await require('node:events').once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/api/v1/auth/';
  async function post(path, status) {
    const response = await fetch(url + path, { method: 'POST' });
    await response.text();
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('x-powered-by'), null);
  }
  await post('login?ok=1', 200);
  for (let i = 0; i < 15; i++) await post('login', 401);
  await post('login', 429);
  for (let i = 0; i < 8; i++) await post('signup', 201);
  await post('signup', 429);
});

test('browser session requires a matching selector and rejects expired tokens', async t => {
  const { randomUUID } = require('node:crypto');
  const jwt = require('jsonwebtoken');
  const { browserSession } = require('../src/middleware/browserSession');
  const requireAuth = require('../src/middleware/requireAuth');
  const key = randomUUID();
  const saved = process.env.JWT_SECRET;
  process.env.JWT_SECRET = key;
  t.after(() => {
    if (saved === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = saved;
  });
  const id = randomUUID();
  const expired = jwt.sign({ sub: 1 }, key, {
    expiresIn: -60, jwtid: randomUUID(), issuer: 'firstgear', audience: 'firstgear-api',
  });
  function request(selector) {
    const req = { get: () => selector, headers: { cookie: 'fg_' + id + '=' + expired } };
    browserSession(req, {}, () => {});
    return req;
  }
  assert.equal(request().headers.authorization, undefined);
  assert.equal(request(randomUUID()).headers.authorization, undefined);
  const req = request(id);
  assert.equal(req.headers.authorization, 'Bearer ' + expired);
  const res = { status(code) { this.code = code; return this; }, json() {} };
  await requireAuth(req, res, () => assert.fail('expired session accepted'));
  assert.equal(res.code, 401);
});
