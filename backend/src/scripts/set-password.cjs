const pool = require('../db/db.cjs');
const { validPassword, hashPassword } = require('../db/password.cjs');

async function main() {
  const phone = (process.argv[2] || '').trim();
  if (!phone || process.argv.length !== 3 || process.stdin.isTTY) {
    throw new Error('Pass the existing account phone as the only argument and supply the password via stdin.');
  }

  let password = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    password += chunk;
    if (Buffer.byteLength(password, 'utf8') > 74) throw new Error('Password exceeds the bcrypt byte limit.');
  }
  password = password.replace(/\r?\n$/, '');
  if (!validPassword(password)) throw new Error('Use a non-empty password of at most 72 UTF-8 bytes.');

  const hash = await hashPassword(password);
  const { rows: [user] } = await pool.query(
    'UPDATE public.users SET password_hash=$2 WHERE phone=$1 AND password_hash IS NULL RETURNING id,role,active',
    [phone, hash]);
  if (!user) throw new Error('No existing account with that phone and a missing password hash.');
  console.log(JSON.stringify(user));
}

main()
  .catch(error => {
    console.error(error.code ? 'Could not set password: ' + error.code : error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
