const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('./db/db.cjs');
const requireAuth = require('./middleware/requireAuth');
const enquiriesRouter = require('./routes/enquiries');

const app = express();
const port = Number(process.env.PORT) || 3000;

app.use(express.json());

const COURSES_QUERY = `
SELECT id, name, vehicle_type, price, included, minutes,
       extra_price, simulators, theory, pickup, rto_support
FROM courses
WHERE active
ORDER BY id;
`;

// Pending M3 confirmation: expected users table columns.
const LOGIN_USER_QUERY = `
SELECT id, phone, full_name, role, active, password_hash
FROM users
WHERE phone = $1
LIMIT 1;
`;

const INVALID_CREDENTIALS = { error: { message: 'Invalid phone or password' } };

const CREATE_OFFICE_USER_QUERY = `
INSERT INTO public.users (full_name, phone, password_hash, role, active)
VALUES ($1, $2, $3, $4, $5)
RETURNING id, full_name, phone, role, active;
`;

const BCRYPT_COST = 12;

app.get('/api/v1/health', (req, res) => {
  res.status(200).json({ data: { status: 'ok' } });
});

app.get('/api/v1/courses', async (req, res) => {
  try {
    const { rows } = await pool.query(COURSES_QUERY);
    res.status(200).json({ data: rows });
  } catch (err) {
    console.error('Failed to query courses:', err.code || 'DB_ERROR');
    res.status(500).json({ error: { message: 'Failed to load courses' } });
  }
});

app.post('/api/v1/auth/login', async (req, res) => {
  const { phone, password } = req.body || {};

  if (!phone || !password || typeof phone !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: { message: 'Phone and password are required' } });
  }

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    console.error('JWT_SECRET is not configured');
    return res.status(500).json({ error: { message: 'Authentication is not configured' } });
  }

  try {
    const { rows } = await pool.query(LOGIN_USER_QUERY, [phone.trim()]);
    const user = rows[0];

    if (!user || !user.active || !user.password_hash) {
      return res.status(401).json(INVALID_CREDENTIALS);
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(401).json(INVALID_CREDENTIALS);
    }

    const token = jwt.sign(
      { sub: user.id, role: user.role },
      jwtSecret,
      { expiresIn: '1d' }
    );

    return res.status(200).json({
      data: {
        token,
        user: {
          id: user.id,
          phone: user.phone,
          full_name: user.full_name,
          role: user.role,
        },
      },
    });
  } catch (err) {
    console.error('Login failed:', err.code || 'AUTH_ERROR');
    return res.status(500).json({ error: { message: 'Failed to process login' } });
  }
});

app.get('/api/v1/auth/me', requireAuth, (req, res) => {
  res.status(200).json({ data: req.user });
});

app.post('/api/v1/users', requireAuth, async (req, res) => {
  if (req.user.role !== 'owner') {
    return res.status(403).json({ error: { message: 'Owner access required' } });
  }

  const { full_name: fullName, phone, password } = req.body || {};

  if (
    typeof fullName !== 'string' ||
    !fullName.trim() ||
    typeof phone !== 'string' ||
    !phone.trim() ||
    typeof password !== 'string' ||
    !password
  ) {
    return res.status(400).json({
      error: { message: 'full_name, phone, and password are required' },
    });
  }

  try {
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    const { rows } = await pool.query(CREATE_OFFICE_USER_QUERY, [
      fullName.trim(),
      phone.trim(),
      passwordHash,
      'office',
      true,
    ]);

    return res.status(201).json({ data: rows[0] });
  } catch (err) {
    if (err && err.code === '23505') {
      return res.status(409).json({ error: { message: 'Phone number already exists' } });
    }
    console.error('Failed to create office user:', (err && err.code) || 'USER_CREATE_ERROR');
    return res.status(500).json({ error: { message: 'Failed to create user' } });
  }
});

app.use('/api/v1', enquiriesRouter);

app.listen(port, () => {
  console.log(`FirstGear backend listening on port ${port}`);
});

