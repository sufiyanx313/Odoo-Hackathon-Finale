// Reference for M2. Actor and payload digest must come from the trusted server.
const q=require('./team_queries.cjs'),erp=require('./queries.cjs');
async function run(pool,x,work){
 for(let i=0;;i++){
  const c=await pool.connect();
  try{
   await c.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
   await c.query(q.context,[x.actor,x.key,x.reason||'']);
   await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[x.key]);
   const out=await work(c);
   await c.query('COMMIT'); return out;
  }catch(e){
   await c.query('ROLLBACK');
   if(i>=2||!(['40001','40P01'].includes(e.code)||(e.code==='23505'&&['bion_decisions_request_key_key','operation_results_pkey'].includes(e.constraint))))throw e;
  }finally{c.release()}
 }
}
function conflict(){throw Error('IDEMPOTENCY_KEY_REUSED')}
function operation(pool,x,write){
 return run(pool,x,async c=>{
  const args=[x.actor,x.scope,x.key],old=(await c.query(q.replay,args)).rows[0];
  if(old)return old.input_digest===x.digest?old.result:conflict();
  const result=await write(c);
  await c.query(q.save,[...args,x.digest,JSON.stringify(result)]);return result;
 });
}
function decide(pool,x,recompute){
 return run(pool,x,async c=>{
  if(!(await c.query("SELECT id FROM users WHERE id=$1 AND active AND role='owner'",[x.actor])).rowCount)throw Error('FORBIDDEN');
  const find=async()=> (await c.query(q.findBionDecision,[x.key])).rows[0];
  const old=await find();
  if(old)return old.decided_by===x.actor&&old.response_data.digest===x.digest?old:conflict();
  await c.query('SELECT id FROM enrollments WHERE id=(SELECT enrollment_id FROM slots WHERE id=$1) FOR UPDATE',[x.slot]);
  await c.query('SELECT id FROM slots WHERE id=$1 FOR UPDATE',[x.slot]);
  const s=(await c.query(q.source,[x.slot])).rows[0];
  if(!s||s.version!==x.version)throw Error('STALE_SCENARIO');
  const m=await recompute(c,s,x.dest);
  if(m.rules!==x.rules||m.preview!==x.preview||(x.choice==='approve'&&!m.allowed))throw Error('STALE_SCENARIO');
  await c.query(q.recordBionDecision,[s.id,x.dest,x.choice,x.reason,m.before,m.after,m.rules,s.version,x.digest]);
  if(x.choice==='approve'&&(await c.query(erp.move,[s.id,s.learner_id,s.starts_at,s.ends_at,x.dest,s.vehicle_id])).rowCount!==1)throw Error('STALE_SCENARIO');
  return find();
 });
}
module.exports={operation,decide};
