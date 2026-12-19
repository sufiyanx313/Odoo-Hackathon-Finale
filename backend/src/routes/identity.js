const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('../db/db.cjs');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();

const LOGIN_USER_QUERY = `
SELECT id, phone, full_name, role, active, password_hash
FROM users
WHERE phone = $1
LIMIT 1;
`;

const CREATE_OFFICE_USER_QUERY = `
INSERT INTO public.users (full_name, phone, password_hash, role, active)
VALUES ($1, $2, $3, $4, $5)
RETURNING id, full_name, phone, role, active;
`;

const INVALID_CREDENTIALS = { error: { message: 'Invalid phone or password' } };
const BCRYPT_COST = 12;

// POST /api/v1/auth/login
router.post('/auth/login', async (req, res) => {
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
    console.error('Login failed:', (err && err.code) || 'AUTH_ERROR');
    return res.status(500).json({ error: { message: 'Failed to process login' } });
  }
});

// GET /api/v1/auth/me
router.get('/auth/me', requireAuth, (req, res) => {
  res.status(200).json({ data: req.user });
});

// POST /api/v1/users (owner-only, creates office accounts only)
router.post('/users', requireAuth, async (req, res) => {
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

module.exports = router;

