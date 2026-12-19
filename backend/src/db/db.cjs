const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const websocket = process.env.DATABASE_TRANSPORT === 'neon-websocket';
const { Pool } = websocket ? require('@neondatabase/serverless') : require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ...(websocket && { connectionTimeoutMillis: 10_000 }),
});

pool.on('error', (error) => console.error('Idle database connection failed:', error.code || error.name));

module.exports = pool;

