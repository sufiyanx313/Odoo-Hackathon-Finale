const { randomUUID } = require('node:crypto');
const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('../db/db.cjs');
const { readForAuth, isConnectionError, profileByPhone, publicProfile } = require('../db/auth-read.cjs');
const { validPassword, hashPassword } = require('../db/password.cjs');
const requireAuth = require('../middleware/requireAuth');

const { cookieName, options } = require('../middleware/browserSession');
const router = express.Router();

const CREATE_OFFICE_USER_QUERY = `
INSERT INTO public.users (full_name, phone, password_hash, role, active)
VALUES ($1, $2, $3, $4, $5)
RETURNING id, full_name, phone, role, active;
`;

const INVALID_CREDENTIALS = { error: { message: 'Invalid phone or password' } };

// Self-service creates a fresh learner only. Never claim existing records by phone.
router.post('/auth/signup',async(req,res)=>{
  const {full_name,phone,password,role}=req.body||{}
  res.set('Cache-Control','no-store')
  if((role && role!=='learner') || typeof full_name!=='string'||!full_name.trim()||full_name.length>100||
    typeof phone!=='string'||!/^\d{10}$/.test(phone)||!validPassword(password)||password.length<10)
    return res.status(400).json({error:{message:'Provide a name, 10-digit phone and a password of at least 10 characters (maximum 72 bytes).'}})
  try{
    const hash=await hashPassword(password)
    await pool.query(`WITH account AS (
      INSERT INTO users(full_name,phone,password_hash,role) VALUES($1,$2,$3,'learner')
      RETURNING id,full_name,phone)
      INSERT INTO learners(user_id,full_name,phone) SELECT id,full_name,phone FROM account`,
      [full_name.trim(),phone,hash])
    return res.status(201).json({data:{created:true}})
  }catch(e){
    if(e.code==='23505')return res.status(409).json({error:{message:'This number already has an account. Sign in instead.'}})
    return res.status(503).json({error:{message:'Could not create your account. Please retry.'}})
  }
})

// POST /api/v1/auth/login
router.post('/auth/login', async (req, res) => {
  const { phone, password } = req.body || {};

  res.set('Cache-Control', 'no-store');
  if (typeof phone !== 'string' || !phone.trim() || !validPassword(password)) {
    return res.status(400).json({ error: { message: 'Phone and password are required' } });
  }

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    console.error('JWT_SECRET is not configured');
    return res.status(500).json({ error: { message: 'Authentication is not configured' } });
  }

  let phase = 'database';
  try {
    const { rows } = await readForAuth(profileByPhone, [phone.trim()]);
    const user = rows[0];

    if (!user || !user.active || !user.password_hash) {
      return res.status(401).json(INVALID_CREDENTIALS);
    }

    phase = 'password check';
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(401).json(INVALID_CREDENTIALS);
    }

    const name = cookieName(req);
    if (name && req.body.expectedRole && req.body.expectedRole !== user.role) {
      return res.status(403).json({ error: { message: 'Select the role assigned to this account.' } });
    }
    phase = 'token signing';
    const token = jwt.sign(
      { sub: user.id, role: user.role },
      jwtSecret,
      { algorithm: 'HS256', expiresIn: '1d' }
    );

    if (name) {
      res.cookie(name, token, { ...options, maxAge: 86400000 });
      return res.status(200).json({ data: { user: publicProfile(user) } });
    }
    return res.status(200).json({
      data: {
        token,
        user: publicProfile(user),
      },
    });
  } catch (err) {
    if (phase === 'database' && isConnectionError(err)) {
      console.error('Login database unavailable:', err.code || 'CONNECTION_INTERRUPTED');
      return res.status(503).json({ error: { code: 'AUTH_DB_UNAVAILABLE', message: 'Login is temporarily unavailable. Try again.' } });
    }
    console.error('Login failed during ' + phase + ':', err.code || err.name || 'AUTH_ERROR');
    return res.status(500).json({ error: { message: 'Failed to process login' } });
  }
});

router.post('/auth/logout', (req, res) => {
  const name = cookieName(req);
  if (name) res.clearCookie(name, options);
  res.status(200).json({ data: { signedOut: true } });
});

// GET /api/v1/auth/me
router.get('/auth/me', requireAuth, (req, res) => {
  res.set('Cache-Control', 'no-store');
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
    !validPassword(password)
  ) {
    return res.status(400).json({
      error: { message: 'full_name, phone, and password are required' },
    });
  }

  try {
    const passwordHash = await hashPassword(password);
    const requestId = req.get('X-Request-Id') || randomUUID();
    res.set('X-Request-Id', requestId);
    const client = await pool.connect();
    let user;
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('fg.actor',$1,true),set_config('fg.request',$2,true)",
        [String(req.user.id), requestId]);
      const { rows } = await client.query(CREATE_OFFICE_USER_QUERY,
        [fullName.trim(), phone.trim(), passwordHash, 'office', true]);
      user = rows[0];
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    return res.status(201).json({ data: user });
  } catch (err) {
    if (err && err.code === '23505') {
      return res.status(409).json({ error: { message: 'Phone number already exists' } });
    }
    console.error('Failed to create office user:', (err && err.code) || 'USER_CREATE_ERROR');
    return res.status(500).json({ error: { message: 'Failed to create user' } });
  }
});

module.exports = router;

