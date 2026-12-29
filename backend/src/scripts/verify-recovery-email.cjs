const pool = require('../db/db.cjs');
const { normalizeEmail } = require('../security/password-recovery');

async function main() {
  const phone = process.argv[2]?.trim();
  if (!phone || process.argv[3] !== '--confirmed' || process.argv.length !== 4 || process.stdin.isTTY) {
    throw new Error('After independently verifying the email, supply the phone and --confirmed, with the email on stdin.');
  }
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 260) throw new Error('Invalid email.');
  }
  const email = normalizeEmail(input);
  if (!email) throw new Error('Invalid email.');

  const result = await pool.query(`
    WITH account AS (
      UPDATE public.users SET email=$2,recovery_verified_email=$2
      WHERE phone=$1 AND active RETURNING id
    ), invalidated AS (
      UPDATE public.auth_reset_requests SET closed_at=now()
      WHERE user_id IN (SELECT id FROM account) AND closed_at IS NULL
    )
    SELECT id FROM account`, [phone, email]);
  if (!result.rowCount) throw new Error('Active account not found.');
  console.log('Recovery email verified for account ID ' + result.rows[0].id);
}

main().catch(error => {
  console.error('Could not verify recovery email:', error.code || error.message);
  process.exitCode = 1;
}).finally(() => pool.end());
