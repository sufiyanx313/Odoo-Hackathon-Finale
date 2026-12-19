// npm install pg dotenv
require('dotenv').config();
const {Pool}=require('pg');
if(!process.env.DATABASE_URL) throw Error('Set DATABASE_URL in backend .env');
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:5});
async function tx(work) {
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const result=await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally { client.release(); }
}
module.exports={pool,tx};
if(require.main===module) pool.query('SELECT name,price FROM courses ORDER BY id')
 .then(r=>console.table(r.rows)).catch(e=>{console.error(e.code || 'Connection failed');process.exitCode=1;}).finally(()=>pool.end());
