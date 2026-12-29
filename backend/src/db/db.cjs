require('../config.cjs');

const websocket = process.env.DATABASE_TRANSPORT === 'neon-websocket';
const { Pool } = websocket ? require('@neondatabase/serverless') : require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: websocket ? 10000 : 3000,
});

pool.on('error', (error) => console.error('Idle database connection failed:', error.code || error.name));

module.exports = pool;

