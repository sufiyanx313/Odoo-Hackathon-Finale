const { setTimeout: delay } = require('node:timers/promises');
const pool = require('./db.cjs');

const CONNECTION_CODES = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE',
  '08000', '08001', '08003', '08006', '57P01', '57P03',
]);

function isConnectionError(error) {
  return CONNECTION_CODES.has(error.code) || CONNECTION_CODES.has(error.cause?.code) ||
    ['Connection terminated due to connection timeout', 'Connection terminated unexpectedly',
      'timeout exceeded when trying to connect'].includes(error.message);
}

async function readForAuth(sql, values) {
  try {
    return await pool.query(sql, values);
  } catch (error) {
    if (!isConnectionError(error)) throw error;
    await delay(200);
    return pool.query(sql, values);
  }
}

const profileFields = `u.id, u.phone, u.full_name, u.role, u.active,
  l.id AS learner_id, i.id AS instructor_id`;
const profileTables = `
  FROM public.users u
  LEFT JOIN public.learners l ON l.user_id=u.id AND u.role='learner'
  LEFT JOIN public.instructors i ON i.user_id=u.id AND u.role='instructor'`;

const profileByPhone = `SELECT ${profileFields},u.password_hash ${profileTables} WHERE u.phone=$1`;
const profileBySession = `SELECT ${profileFields} ${profileTables} WHERE u.id=$1 AND EXISTS (
  SELECT 1 FROM public.auth_sessions s WHERE s.id=$2 AND s.user_id=u.id AND s.expires_at>now()
)`;

function publicProfile(user) {
  const { id, phone, full_name, role, learner_id, instructor_id } = user;
  return { id, phone, full_name, role, learner_id, instructor_id };
}

module.exports = { readForAuth, isConnectionError, profileByPhone, profileBySession, publicProfile };
