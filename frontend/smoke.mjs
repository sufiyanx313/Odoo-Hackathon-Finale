// Opt-in integration test. All mutations target a new loopback-only disposable container.
import {execFileSync,spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {createRequire} from 'node:module'
import {readFileSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {chromium,expect} from '@playwright/test'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const require=createRequire(new URL('../backend/package.json',import.meta.url))
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true}).trim()
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const secret=()=>randomBytes(24).toString('hex')
const password=secret()
const sql=[readFileSync('../database/INSTALL.sql','utf8')]
const container=docker('run','-d','--rm','-p','127.0.0.1::5432','-e','POSTGRES_PASSWORD='+password,'postgres:16')
assert.match(container,/^[0-9a-f]{64}$/)
const children=[]
let browser,server,p,pool
try{
  const port=Number(docker('port',container,'5432/tcp').split(':').at(-1))
  assert.ok(port>0)
  const db='postgres://postgres:'+password+'@127.0.0.1:'+port+'/postgres'
  pool=new (require('pg').Pool)({connectionString:db})
  for(let i=0;i<40;i++){
    try{await pool.query('SELECT 1');break}catch{await wait(500)}
  }
  for(const script of sql)await pool.query(script)
  const roles=['owner','office','learner','parent','instructor','fleet']
  const hash=await require('bcrypt').hash(password,6)
  for(let i=0;i<roles.length;i++)await pool.query('INSERT INTO users(full_name,phone,role,password_hash) VALUES ($1,$2,$3,$4)',[
    ['Aman Shah','Meera Shah','Dev Roy','Nina Roy','Kunal Sen','Aditi Kapoor'][i],'900000000'+i,roles[i],hash
  ])
  await pool.query(`
    SET TIME ZONE 'Asia/Kolkata';
    INSERT INTO learners(user_id,full_name,phone) VALUES (3,'Dev Roy','9000000002');
    INSERT INTO guardians VALUES (1,4,'parent',true);
    INSERT INTO instructors(user_id,gender,qualification,hourly_rate) VALUES (5,'male','both',230);
    INSERT INTO vehicles(plate,label,vehicle_type,dual_control) VALUES ('TEST-001','Car 01','car',true);
    INSERT INTO shifts(instructor_id,starts_at,ends_at) SELECT 1,current_date+i+time '06:00',current_date+i+time '18:00' FROM generate_series(-1,2)i;
    INSERT INTO enquiries(learner_id,course_id,vehicle_type,source,follow_up_at) VALUES (1,3,'car','call',now());
    INSERT INTO enrollments(learner_id,course_id,enquiry_id) VALUES (1,3,1);
    INSERT INTO licence_cases(enrollment_id,stage) VALUES(1,'documents');
    INSERT INTO slots(kind,learner_id,enrollment_id,instructor_id,vehicle_id,starts_at,ends_at) VALUES
      ('lesson',1,1,1,1,current_date-1+time '07:00',current_date-1+time '07:45');
    INSERT INTO questions(topic,prompt,options,correct_index) VALUES ('Basics','Choose the first option','["First","Second"]',0);
  `)
  const env={...process.env,RUN_WORKER:'false',JWT_SECRET:secret(),REDIS_URL:'',DATABASE_URL:db,DATABASE_TRANSPORT:'pg',
    ERP_PORT:'5492',IDENTITY_PORT:'5491',GATEWAY_PORT:'5490',UPLOAD_DIR:resolve('test-results/test-documents')}
  for(const name of ['erp','identity','gateway'])children.push(spawn(process.execPath,['../backend/src/services/'+name+'.js'],{env,stdio:'inherit',windowsHide:true}))
  server=await createServer({server:{host:'127.0.0.1',port:5493,strictPort:true,proxy:{'/api':{target:'http://127.0.0.1:5490'}}}})
  await server.listen()
  browser=await chromium.launch({channel:'chrome'})
  p=await browser.newPage({viewport:{width:1280,height:900}})
  const errors=[]
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  p.on('response',r=>{if(r.status()>=400&&r.url().includes('/api/'))console.log('API',r.status(),r.url())})
  p.setDefaultTimeout(32000)
  const btn=(name,el=p)=>el.getByRole('button',{name,exact:true}).first().click()
  const link=name=>p.getByRole('link',{name,exact:true}).first().click()
  const label=name=>p.getByLabel(name,{exact:true})
  const see=async s=>p.getByText(s,{exact:true}).first().waitFor()
  const dialog=p.getByRole('dialog')
  const shot=async name=>{
    await p.evaluate(()=>document.fonts.ready)
    await p.screenshot({path:'test-results/live-'+name+'.png',fullPage:true,animations:'disabled'})
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow on '+name)
  }
  async function login(role){
    await p.goto('http://127.0.0.1:5493/')
    await label('Phone number').fill('900000000'+roles.indexOf(role))
    await p.locator('input[name=password]').fill(password)
    await btn('Sign in')
    await p.waitForURL('**/'+role+'/overview')
    await p.locator('.live .portal').waitFor()
    await p.waitForFunction(()=>!document.querySelector('.skeleton'))
    console.log('Signed in',role)
  }
  await p.goto('http://127.0.0.1:5493/')
  await expect(p.getByRole('radio')).toHaveCount(6)
  await shot('roles')
  await btn('Sign up as a learner')
  await label('Full name').fill('Test User')
  await label('Phone number').fill('9876543200')
  await p.locator('input[name=password]').fill(password)
  await p.locator('input[name=confirm]').fill(password)
  await btn('Create account')
  await p.waitForURL('**/learner/overview')
  console.log('Learner signup OK')
  await login('office')
  await shot('office')
  await link('Courses')
  await see('Car + Licence')
  await p.locator('section').filter({hasText:'Car + Licence'}).getByText('New enquiry').click()
  await label('Phone').fill('9000000123')
  await label('Learner name').fill('Maya Kapoor')
  await btn('Save enquiry')
  await btn('View timeline')
  await see('Enquiry · #2')
  await link('Learners')
  await label('Find learner').fill('Maya')
  await p.locator('button.jump').filter({hasText:'Maya Kapoor'}).click()
  await see('Enquiry · #2')
  console.log('Office checkpoint OK')
  await link('Enquiries')
  await btn('Enrol')
  for(const name of ['id_proof','address_proof','photo'])await p.locator('input[name='+name+']').setInputFiles('test-results/live-office.png')
  await label('Government fee (₹)').fill('500')
  const box=await p.locator('canvas').boundingBox()
  await p.mouse.move(box.x+28,box.y+24);await p.mouse.down();await p.mouse.move(box.x+90,box.y+45);await p.mouse.up()
  await btn('Confirm enrolment')
  await see('Course invoice')
  await expect(dialog).toContainText('₹11,000')
  await btn('Close',dialog)
  await link('Fees')
  await p.locator('tbody button.link').first().click()
  await label('Amount received').fill('500')
  await btn('Record payment')
  await see('Payment recorded')
  console.log('Billing and payment OK')
  await login('owner')
  await link('Reports')
  await see('Collections by course')
  await link('Payroll')
  await see('Teaching payouts')
  await link('Shift review')
  await see('Kunal Sen')
  await link('Audit trail')
  await see('Recent changes')
  await link('Scale with BION')
  await see('Suggested')
  await p.locator('input[readonly]').first().waitFor()
  await btn('Manual simulation')
  await label('Interested learners').fill('4')
  await btn('Analyse')
  await p.locator('.outcome').waitFor()
  await btn('Suggested')
  assert.equal(await label('Interested learners').inputValue(),'0')
  await shot('bion')
  await btn('My account')
  await btn('Sign out')
  await p.setViewportSize({width:375,height:880})
  await shot('login')
  await login('instructor')
  const yesterday=new Date(Date.now()-18.5*3600000).toISOString().slice(0,10)
  await label('Teaching date').fill(yesterday)
  await btn('Complete')
  await p.locator('select[name=Steering]').selectOption('4')
  await label('Instructor remarks').fill('Good mirror checks')
  await btn('Save lesson log')
  await see('Progress updated')
  await login('parent')
  await see('Good mirror checks')
  await label('Compare skill').selectOption('Steering')
  await see('First assessment')
  await shot('parent')
  await btn('My account')
  await btn('Sign out')
  await login('learner')
  await see('Good mirror checks')
  await shot('learner')
  await btn('Book lesson')
  await label('Date').fill(new Date(Date.now()+29.5*3600000).toISOString().slice(0,10))
  await btn('09:00')
  await btn('Confirm booking')
  await see('Booking confirmed')
  await link('Schedule')
  await btn('Move')
  await label('Date').fill(new Date(Date.now()+29.5*3600000).toISOString().slice(0,10))
  await btn('10:00')
  await btn('Confirm move')
  await see('Lesson moved')
  await btn('Cancel')
  await btn('Confirm cancellation')
  await see('Lesson cancelled')
  await link('Practice quiz')
  await btn('First');await btn('Submit answers')
  await see('1 / 1 · Ready')
  await login('fleet')
  await see('Car 01')
  await btn('Car 01')
  await shot('fleet')
  await dialog.locator('select').first().selectOption('fuel')
  await label('Cost (₹)').fill('250')
  await btn('Record event')
  await see('Vehicle updated')
  await login('owner')
  await shot('mobile-owner')
  await link('Payroll')
  await btn('Record payout')
  await dialog.locator('select').first().selectOption('1')
  await label('Payment reference').fill('PAY-DEMO')
  await btn('Record payout',dialog)
  await see('Payout recorded')
  await link('Licence')
  const record=p.getByRole('row').filter({hasText:'Dev Roy'})
  const issued=new Date(Date.now()-35*86400000).toISOString().slice(0,10)
  const testDay=new Date(Date.now()+29.5*3600000).toISOString().slice(0,10)
  for(const [name,fields] of [['LL applied',{application_ref:'FG-TEST'}],['LL test',{ll_test_at:issued+'T12:00'}],['LL issued',{ll_number:'TEST-LL',ll_issued:issued}]]){
    await btn(name,record)
    for(const [k,v] of Object.entries(fields))await dialog.locator('input[name='+k+']').fill(v)
    await btn('Save',dialog)
    await expect(dialog).toHaveCount(0)
  }
  await btn('Book test',record)
  await label('Start · IST').fill(testDay+'T12:00')
  await label('End · IST').fill(testDay+'T12:30')
  await btn('Save',dialog)
  await see('Driving test booked')
  console.log('Licence stages and RTO booking OK')
  await btn('Quick access')
  await label('Find a page').fill('Reports')
  await dialog.getByRole('link',{name:'Reports'}).click()
  await see('Collections by course')
  await link('Scale with BION')
  await p.locator('input[readonly]').first().waitFor()
  await shot('mobile-bion')
  assert.deepEqual(errors,[])
  console.log('FirstGear gateway and browser smoke passed')
}catch(error){
  if(p){console.log((await p.locator('body').innerText()).slice(-450));await p.screenshot({path:'test-results/live-error.png'})}
  console.error(error.message.slice(0,650),error.stack?.split('\n').filter(l=>l.includes('smoke.mjs')).at(-1))
  process.exitCode=1
}finally{
  await browser?.close();await server?.close()
  for(const c of children)c.kill()
  await pool?.end()
  docker('stop','-t','1',container)
}
