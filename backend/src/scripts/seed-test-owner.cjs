const bcrypt = require('bcrypt');
const pool = require('../db/db.cjs');

const BCRYPT_COST = 12;

const EXISTING_ACTIVE_OWNER_QUERY = `
SELECT id
FROM public.users
WHERE role = 'owner' AND active = true
LIMIT 1;
`;

const EXISTING_PHONE_QUERY = `
SELECT id
FROM public.users
WHERE phone = $1
LIMIT 1;
`;

const INSERT_OWNER_QUERY = `
INSERT INTO public.users (full_name, phone, password_hash, role, active)
VALUES ($1, $2, $3, $4, $5)
RETURNING id, full_name, phone, role, active;
`;

function readPasswordFromStdin() {
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => {
      resolve(data.replace(/\r?\n$/, ''));
    });
    process.stdin.on('error', reject);
  });
}

async function main() {
  const fullName = (process.argv[2] || '').trim();
  const phone = (process.argv[3] || '').trim();

  if (!fullName || !phone) {
    console.error('Usage: node src/scripts/seed-test-owner.cjs "<full_name>" "<phone>"');
    process.exitCode = 1;
    return;
  }

  const password = await readPasswordFromStdin();
  if (!password) {
    console.error('Password must be provided via stdin.');
    process.exitCode = 1;
    return;
  }

  try {
    const existingOwner = await pool.query(EXISTING_ACTIVE_OWNER_QUERY);
    if (existingOwner.rowCount > 0) {
      console.error('Stopped: an active owner already exists. No account was modified.');
      process.exitCode = 1;
      return;
    }

    const existingPhone = await pool.query(EXISTING_PHONE_QUERY, [phone]);
    if (existingPhone.rowCount > 0) {
      console.error('Stopped: phone number is already in use. No account was modified.');
      process.exitCode = 1;
      return;
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);

    const { rows } = await pool.query(INSERT_OWNER_QUERY, [
      fullName,
      phone,
      passwordHash,
      'owner',
      true,
    ]);

    console.log(JSON.stringify(rows[0], null, 2));
  } catch (err) {
    if (err && err.code === '23505') {
      console.error('Stopped: phone number or unique constraint already exists.');
    } else {
      console.error('Failed to seed owner:', (err && err.code) || 'SEED_ERROR');
    }
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();

