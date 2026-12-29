// Separate local school for six-role walkthroughs. It never connects to Neon.
import {execFileSync,spawn} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {createServer} from 'vite'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const require=createRequire(new URL('../backend/package.json',import.meta.url))
const secret=()=>randomBytes(18).toString('hex')
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true}).trim()
const dbPass=secret()
const container=docker('run','-d','--rm','-p','127.0.0.1::5432','-e','POSTGRES_PASSWORD='+dbPass,'postgres:16')
const children=[]
let server
async function close(){
  await server?.close()
  for(const child of children)child.kill()
  docker('stop','-t','1',container)
}
process.once('SIGINT',async()=>{await close();process.exit()})
try{
 const port=Number(docker('port',container,'5432/tcp').split(':').at(-1))
 const db='postgres://postgres:'+dbPass+'@127.0.0.1:'+port+'/postgres'
 const pool=new (require('pg').Pool)({connectionString:db})
 for(let i=0;i<40;i++){try{await pool.query('select 1');break}catch{await new Promise(r=>setTimeout(r,500))}}
 for(const path of ['INSTALL.sql','migrations/18_auth_recovery.sql','seeds/10_team_seed.sql'])await pool.query(readFileSync('../database/'+path,'utf8'))
 const accounts=[]
 const roles=['owner','office','instructor','learner','parent','fleet']
 for(const [i,role] of roles.entries()){
   const phone='900000000'+i,password=randomBytes(10).toString('base64url')
   const hash=await require('bcrypt').hash(password,10)
   const name=['Aman Shah','Mira Rao','Anita Joshi','Dev Roy','Nina Roy','Arjun Desai'][i]
   const a=await pool.query('UPDATE users SET phone=$1,password_hash=$2,full_name=$3 WHERE id=(SELECT min(id) FROM users WHERE role=$4) RETURNING id',[phone,hash,name,role])
   if(!a.rowCount)throw Error('Missing demo role '+role)
   if(role==='learner')await pool.query('UPDATE learners SET phone=$1,full_name=$2 WHERE user_id=$3',[phone,name,a.rows[0].id])
   accounts.push({role,phone,password})
 }
 await pool.query("UPDATE enquiries SET course_id=(SELECT id FROM courses WHERE name='Car Learner'),follow_up_at=now()+interval '5 minutes' WHERE id<=4")
 const appPass=secret()
 await pool.query("ALTER ROLE firstgear_app PASSWORD '"+appPass+"'")
 await pool.end()
 const env={...process.env,API_HOST:'127.0.0.1',SESSION_COOKIE_SECURE:'false',NODE_ENV:'production',JWT_SECRET:secret(),REDIS_URL:'',DATABASE_URL:'postgres://firstgear_app:'+appPass+'@127.0.0.1:'+port+'/postgres',DATABASE_TRANSPORT:'pg',
 RUN_WORKER:'false',ERP_PORT:'5402',IDENTITY_PORT:'5401',GATEWAY_PORT:'5400',UPLOAD_DIR:resolve('test-results/demo-documents')}
 for(const name of ['erp','identity','gateway'])children.push(spawn(process.execPath,['../backend/src/services/'+name+'.js'],{env,stdio:'inherit',windowsHide:true}))
 await new Promise(r=>setTimeout(r,2200))
 if(children.some(c=>c.exitCode!==null))throw Error('Demo port unavailable')
 server=await createServer({define:{'import.meta.env.VITE_LOCAL_SCHOOL':'"true"','import.meta.env.VITE_USE_FIXTURES':'"false"'},server:{host:'127.0.0.1',port:5175,strictPort:true,proxy:{'/api':{target:'http://127.0.0.1:5400'}}}})
 await server.listen()
 for(const account of accounts){
   const response=await fetch('http://127.0.0.1:5175/api/v1/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone:account.phone,password:account.password})})
   if((await response.json()).data?.user?.role!==account.role)throw Error('Role verification failed')
   console.log('Verified',account.role)
 }
 writeFileSync('../backend/.env.demo-accounts','FirstGear local school only · http://127.0.0.1:5175/\n\nRole        Phone          Password\n'+accounts.map(a=>a.role.padEnd(12)+a.phone+'     '+a.password).join('\n')+'\n',{mode:0o600})
 console.log('Local school ready on 5175')
}catch(e){console.error(e.code||e.name,e.message.slice(0,150));await close();process.exit(1)}
