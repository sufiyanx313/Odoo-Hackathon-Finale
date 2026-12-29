const { createHmac } = require('node:crypto');
const pool = require('../db/db.cjs');

function keyFor(scope, value) {
  return scope + ':' + createHmac('sha256', process.env.JWT_SECRET).update(value).digest('hex');
}

async function increment(key, windowMs) {
  const { rows: [row] } = await pool.query(`
    INSERT INTO public.auth_limits(key,hits,expires_at)
    VALUES ($1,1,clock_timestamp()+$2::int*interval '1 millisecond')
    ON CONFLICT(key) DO UPDATE SET
      hits=CASE WHEN auth_limits.expires_at<=clock_timestamp() THEN 1 ELSE auth_limits.hits+1 END,
      expires_at=CASE WHEN auth_limits.expires_at<=clock_timestamp() THEN EXCLUDED.expires_at ELSE auth_limits.expires_at END
    RETURNING hits,expires_at`, [key, windowMs]);
  return { totalHits: row.hits, resetTime: row.expires_at };
}

function postgresStore(scope) {
  return {
    prefix: scope + ':',
    init(options) { this.windowMs = options.windowMs; },
    increment(ip) { return increment(keyFor(scope, ip), this.windowMs); },
    async decrement(ip) {
      await pool.query('UPDATE public.auth_limits SET hits=greatest(0,hits-1) WHERE key=$1', [keyFor(scope, ip)]);
    },
    async resetKey(ip) {
      await pool.query('DELETE FROM public.auth_limits WHERE key=$1', [keyFor(scope, ip)]);
    },
  };
}

module.exports = { keyFor, increment, postgresStore };
