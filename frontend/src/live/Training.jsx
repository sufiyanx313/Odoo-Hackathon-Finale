import {Vehicle,FleetIssues,Leave} from './Actions'
import {useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowRight,ChevronRight,CalendarDays,BookOpen,Car,ClipboardCheck} from 'lucide-react'
import {useAuth} from '../portal/Access'
import {Load,Sheet,Window,Field,Empty,Table,Jump,Export,useRead,useLive,day,date,stamp,clock,words,rupees} from './common'
import DrivingMap from '../features/DrivingMap'

export function Booking({enquiry,enrollment,slot,close}){
  const {api}=useAuth()
  const {refresh,notify}=useLive()
  const [when,choose]=useState(day())
  const [start,pick]=useState('')
  const [pair,select]=useState(0)
  const query=new URLSearchParams({date:when,...(enquiry?{enquiry_id:enquiry.id}:{enrollment_id:slot?.enrollment_id||enrollment}),...(slot?{slot_id:slot.id}:{})})
  const q=useRead(when?'/availability?'+query:null)
  const choices=q.data?.find(t=>t.starts_at===start)?.options||[]
  return <Window title={slot?'Move lesson':enquiry?'Book trial':'Book lesson'} wide close={close} disabled={!choices[pair]||q.pending} submit={slot?'Confirm move':'Confirm booking'} save={async f=>{
    const {vehicle_id,instructor_id}=choices[pair]
    const fields={vehicle_id,instructor_id,starts_at:start}
    try{
      if(slot)await api.patch('/slots/'+slot.id,fields)
      else await api.post('/slots',{...fields,...(enquiry?{kind:'trial',enquiry_id:enquiry.id}:{kind:'lesson',enrollment_id:enrollment}),pickup_address:f.pickup?.trim()||null})
    }catch(e){if(e.status===409){pick('');q.retry()}throw e}
    refresh();notify(slot?'Lesson moved':'Booking confirmed')
  }}>
    <Field label="Date" type="date" min={day()} value={when} onChange={e=>{choose(e.target.value);pick('');select(0)}}/>
    {when&&<Load q={q}>{items=>items.length?<div className="times">{items.map(t=><button type="button" aria-pressed={start===t.starts_at} key={t.starts_at} onClick={()=>{pick(t.starts_at);select(0)}}>{clock(t.starts_at)}</button>)}</div>:<Empty>No matching slots on this date</Empty>}</Load>}
    {choices.length>0&&<Field label="Instructor and vehicle" options={choices.map((o,i)=>({value:i,label:o.instructor_name+' · '+o.vehicle_label}))} value={pair} onChange={e=>select(+e.target.value)}/>}
    {!slot&&<Field name="pickup" label="Pickup address" placeholder="Leave blank for school pickup"/>}
  </Window>
}
export function Agenda(){
  const {api,role}=useAuth()
  const {notify,refresh}=useLive()
  const q=useRead('/workspace/agenda')
  const [edit,set]=useState(null)
  const [search,write]=useState('')
  const slot=edit?.slot
  const [leave,open]=useState(false)
  return <div className="flow">
    {role!=='learner'&&<div className="rowControls"><button className="secondary" onClick={()=>open(true)}>Instructor leave</button></div>}
    {leave&&<Leave close={()=>open(false)}/>}
    <Sheet title="Upcoming bookings" action={role!=='learner'&&<Link className="link" to={'/'+role+'/learners'}>Find learner</Link>}>
      <div className="inside"><input type="search" aria-label="Filter schedule" placeholder="Filter by name, vehicle or date" onChange={e=>write(e.target.value)}/></div>
      <Load q={q}>{items=> <Table labels={['Start · IST','Learner','Instructor','Vehicle','Actions']} rows={items.filter(s=>[s.learner_name,s.instructor_name,s.vehicle,stamp(s.starts_at)].join(' ').toLowerCase().includes(search.toLowerCase())).map(s=>[
        stamp(s.starts_at),s.learner_name,s.instructor_name,s.vehicle,s.kind==='lesson'?<div className="inlineActions">
          {Date.parse(s.starts_at)-Date.now()>=10800000&&<button className="link" onClick={()=>set({slot:s,move:true})}>Move</button>}
          {Date.parse(s.starts_at)>Date.now()&&<button onClick={()=>set({slot:s})}>Cancel</button>}</div>:words(s.kind)
      ])}/>}</Load>
    </Sheet>
    {role==='learner'&&<Link className="link" to="/learner/overview">Book a lesson from my courses <ArrowRight size={16}/></Link>}
    {edit&&(edit.move?<Booking slot={slot} close={()=>set(null)}/>:<Window title="Cancel lesson" close={()=>set(null)} submit="Confirm cancellation" save={async()=>{
      await api.post('/slots/'+slot.id+'/cancel');refresh();notify('Lesson cancelled')
    }}><p>{slot.learner_name} · {stamp(slot.starts_at)}</p><p>Cancelling within three hours of the lesson uses one credit.</p></Window>)}
  </div>
}
export function Instructor(){
  const [when,set]=useState(day())
  const {api}=useAuth()
  const {notify,refresh}=useLive()
  const [slot,select]=useState(null)
  const q=useRead('/slots?date='+when)
  return <div className="flow">
    <div className="rowControls"><input aria-label="Teaching date" type="date" value={when} onChange={e=>set(e.target.value||day())}/><button className="secondary" onClick={()=>set(day())}>Today</button><Link className="primary" to="/instructor/learners">Learner records</Link></div>
    <Load q={q}>{items=>{
      const completed=items.filter(s=>s.status==='completed')
      const next=items.find(s=>s.status==='booked'&&Date.parse(s.ends_at)>Date.now())
      return <><div className="morning liveHero"><DrivingMap/><div className="kicker">Teaching schedule</div>
        <h2>{next?clock(next.starts_at)+' · '+next.learner_name:completed.length+' of '+items.length+' completed'}</h2>
        <p>{completed.reduce((n,s)=>n+Number(s.taught_minutes),0)} min taught · {items.length-completed.length} open lessons</p></div>
        <Sheet title={date(when)}>{!items.length&&<Empty>No assigned lessons on this day</Empty>}
          {items.map(s=><div className="jump" key={s.id}><b>{clock(s.starts_at)}</b><span><b>{s.learner_name}</b><small>{words(s.kind)} · until {clock(s.ends_at)}</small></span>
            {s.status==='booked'&&Date.parse(s.ends_at)<=Date.now()?<button className="secondary" onClick={()=>select(s)}>Complete</button>:<span className="badge">{words(s.status)}</span>}
          </div>)}
        </Sheet></>
    }}</Load>
    {slot&&<Window title={'Lesson · '+slot.learner_name} close={()=>select(null)} submit="Save lesson log" save={async f=>{
      const skills=['Steering','Reverse parking','Hill start','Balance'].filter(k=>f[k]).map(skill=>({skill,score:+f[skill]}))
      if(!skills.length)throw Error('Score at least one skill.')
      const iso=t=>day(slot.starts_at)+'T'+t+':00+05:30'
      await api.post('/slots/'+slot.id+'/complete',{taught_minutes:+f.minutes,remarks:f.remarks,skill_notes:skills,
        driving_log:slot.vehicle_id?{started_at:iso(f.start),ended_at:iso(f.end)}:null})
      refresh();notify('Progress updated')
    }}>
      <Field type="number" required name="minutes" min="1" label="Minutes taught" defaultValue={(new Date(slot.ends_at)-new Date(slot.starts_at))/60000}/>
      {slot.vehicle_id&&<div className="fields"><Field type="time" name="start" required label="Driving start" defaultValue={clock(slot.starts_at)}/><Field type="time" name="end" required label="Driving end" defaultValue={clock(slot.ends_at)}/></div>}
      <div className="fields">{['Steering','Reverse parking','Hill start','Balance'].map(k=><Field key={k} label={k} name={k} options={[{value:'',label:'Not assessed'},1,2,3,4,5]}/>)}</div>
      <label>Instructor remarks<textarea name="remarks"/></label>
    </Window>}
  </div>
}
function Journal({lessons}){
  const [skill,pick]=useState('')
  const options=[...new Set(lessons.flatMap(l=>l.skill_notes.map(n=>n.skill)))]
  const visible=lessons.filter(l=>!skill||l.skill_notes.some(n=>n.skill===skill))
  const scores=visible.map(l=>l.skill_notes.find(n=>n.skill===skill)?.score)
  const rows=visible.map(l=>[stamp(l.starts_at),l.instructor_name,l.taught_minutes,l.remarks||'',...options.map(k=>l.skill_notes.find(n=>n.skill===k)?.score??'')])
  const change=scores[0]-scores.at(-1)
  return <>
    <h2>Lesson journal</h2>
    {!lessons.length?<Empty>No completed lessons yet</Empty>:<div className="rowControls">
      <select className="field" aria-label="Compare skill" value={skill} onChange={e=>pick(e.target.value)}>
        <option value="">All skills</option>{options.map(s=><option key={s}>{s}</option>)}
      </select>
      <Export name="progress" rows={[[ 'Start (IST)','Instructor','Minutes','Remarks',...options],...rows]}/>
    </div>}
    {skill&&<div className="trend">
      <b>{skill} · {scores[0]}/5</b>
      <small>{scores.length===1?'First assessment':(change>0?'+':'')+change+' since first assessment · '+scores.length+' scores'}</small>
      <div>{scores.slice(0,12).reverse().map((s,i)=><i key={i} style={{height:s*12}} title={s+'/5'}>{s}</i>)}</div>
    </div>}
    {visible.map((l,i)=><details className="journal" key={skill+l.slot_id} open={i===0}><summary>{stamp(l.starts_at)} · {l.instructor_name}<ChevronRight size={15}/></summary>
      <small>{l.taught_minutes} minutes · {words(l.kind)}</small><p>{l.remarks}</p>
      {l.skill_notes.map(s=><div key={s.skill}><div className="marks"><span>{s.skill}</span>{[1,2,3,4,5].map(j=><i key={j} className={j<=s.score?'hit':''}/>)}<b>{s.score}/5</b></div><small>{s.notes}</small></div>)}
    </details>)}
  </>
}
export function Progress({id}){
  const q=useRead('/learners/'+id+'/progress')
  const {role}=useAuth()
  const [book,set]=useState(null)
  const [test,view]=useState(null)
  return <Load q={q}>{p=><div className="inside progressArea">
    {p.course_balances.map(b=><div key={b.enrollment_id} className="courseProgress">
      <div className="line"><h2>{b.course_name}</h2><span className="badge">{words(b.status)}</span></div>
      {b.included>0&&<><progress value={b.completed} max={b.included}/><div>{b.completed} of {b.included} complete · {b.reserved} reserved · {b.bookable} available</div></>}
      <div className="rowControls">
        {['learner','office','owner'].includes(role)&&b.status==='active'&&b.bookable>0&&<button className="secondary" onClick={()=>set(b.enrollment_id)}>Book lesson</button>}
        {role!=='instructor'&&/licence/i.test(b.course_name)&&<button className="link" onClick={()=>view(b.enrollment_id)}>Test history</button>}
      </div>
    </div>)}
    {p.readiness&&<div className="success">Last quiz · {p.readiness.correct}/{p.readiness.total} · {p.readiness.ready?'Ready':'Keep practising'}</div>}
    <Journal lessons={p.lessons}/>
    {book&&<Booking enrollment={book} close={()=>set(null)}/>}
    {test&&<Window wide title="Test history" close={()=>view(null)}><TestHistory enrollment={test}/></Window>}
  </div>}</Load>
}
export function Personal(){
  const {role}=useAuth()
  const {child,selectChild}=useLive()
  const parent=role==='parent'
  const q=useRead(parent?'/learners/linked':'/workspace/me')
  const sessions=useRead(parent?null:'/workspace/agenda')
  return <Load q={q}>{data=>{
    const list=parent?data:data?[data]:[]
    const current=list.find(l=>l.learner_id===child)||list[0]
    if(!current)return <Sheet><Empty>No learner is linked to this account. Contact the office.</Empty></Sheet>
    const next=sessions.data?.[0]
    return <div className="flow">
      {parent&&list.length>1&&<Field label="Learner" options={list.map(l=>({value:l.learner_id,label:l.full_name}))} value={current.learner_id} onChange={e=>selectChild(+e.target.value)}/>}
      {!parent&&<div className="morning liveHero"><DrivingMap/><div className="kicker">Next lesson</div>
        <Load q={sessions}><h2>{next?stamp(next.starts_at):'Plan your next drive'}</h2>{next&&<p>{next.instructor_name} · {next.vehicle}</p>}</Load>
        <Link to="/learner/schedule">My bookings <ArrowRight size={15}/></Link></div>}
      <div className={parent?'flow':'desk'}><Sheet title={current.full_name}><Progress key={current.learner_id} id={current.learner_id}/></Sheet>
        {!parent&&<Sheet title="Practice and plan"><Jump icon={ClipboardCheck} title="Practice quiz" hint="Check your readiness" to="/learner/quiz"/><Jump icon={CalendarDays} title="Schedule" hint="Move or cancel lessons" to="/learner/schedule"/><Jump icon={BookOpen} title="My invoices" hint="Check outstanding fees" to="/learner/fees"/></Sheet>}
      </div>
    </div>
  }}</Load>
}
export function Quiz(){
  const q=useRead('/quizzes/next')
  const {api}=useAuth()
  const [answers,choose]=useState({})
  const [result,show]=useState(null)
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  return <Load q={q}>{quiz=>{
    const n=quiz.questions.length
    const done=Object.keys(answers).length
    async function submit(){
      wait(true);fail('')
      try{show(await api.post('/attempts',{quiz_token:quiz.quiz_token,answers:quiz.questions.map(x=>({question_id:x.id,selected_index:answers[x.id]}))}))}
      catch(e){fail(e.message)}finally{wait(false)}
    }
    return result?<Sheet title={result.correct+' / '+result.total+' · '+(result.ready?'Ready':'More practice needed')}><div className="inside"><button className="secondary" onClick={()=>{choose({});show(null);q.retry()}}>New quiz</button></div></Sheet>:
      <div className="desk"><div className="flow">{quiz.questions.map((x,i)=><Sheet key={x.id} title={(i+1)+'. '+x.prompt}><div className="inside quiz">
        {x.options.map((label,j)=><button className="secondary" key={j} aria-pressed={answers[x.id]===j} onClick={()=>choose({...answers,[x.id]:j})}>{label}</button>)}
      </div></Sheet>)}</div>
      <div className="quizSide"><Sheet title={done+' of '+n+' answered'}><div className="inside"><progress value={done} max={n}/><p>Pass mark · {quiz.threshold}%</p>
       {error&&<div className="fault" role="alert">{error}</div>}<button className="primary" disabled={busy||done!==n||q.pending} onClick={submit}>Submit answers</button></div></Sheet></div></div>
  }}</Load>
}
function TestHistory({enrollment}){
  const q=useRead('/tests?enrollment_id='+enrollment)
  const {api,role}=useAuth()
  const {refresh,notify}=useLive()
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const [choice,select]=useState(null)
  const [stars,rate]=useState(null)
  const [feedback,write]=useState('')
  async function post(path,body){
    wait(true);fail('')
    try{await api.post(path,body);select(null);refresh();notify('Saved')}catch(e){fail(e.message)}finally{wait(false)}
  }
  return <Load q={q}>{r=><div>
    <p>{words(r.stage)} · Eligible {date(r.eligible_on)} · Expires {date(r.expires_on)}</p>
    {r.tests.map(t=><div key={t.id} className="item">{stamp(t.starts_at)} · {words(t.result||t.status)}
      {t.status==='booked'&&['office','owner'].includes(role)&&Date.parse(t.ends_at)<=Date.now()&&<div className="rowControls">{['pass','fail'].map(v=><button type="button" className="secondary" key={v} disabled={busy} onClick={()=>select({id:t.id,result:v})}>Record {v}</button>)}
        {choice?.id===t.id&&<button type="button" className="primary" disabled={busy} onClick={()=>post('/tests/'+t.id+'/result',{result:choice.result})}>Confirm {choice.result}</button>}</div>}
    </div>)}
    {r.review&&<p>{r.review.offered_course_name&&'Next course · '+r.review.offered_course_name}</p>}
    {r.review&&!r.review.submitted&&role==='learner'&&<>
      <h2>Rate your course</h2>
      <div className="times">{[1,2,3,4,5].map(n=><button type="button" key={n} aria-pressed={n===stars} onClick={()=>rate(n)}>{n} / 5</button>)}</div>
      <label>Feedback<textarea value={feedback} onChange={e=>write(e.target.value)} maxLength={1000}/></label>
      <button type="button" disabled={busy||!stars} className="secondary" onClick={()=>post('/reviews',{enrollment_id:enrollment,stars,feedback:feedback.trim()||null})}>Submit review</button>
    </>}
    {error&&<div role="alert" className="fault">{error}</div>}
  </div>}</Load>
}
const transition={documents:['ll_applied','application_ref'],ll_applied:['ll_test','ll_test_at'],ll_test:['ll_issued','ll_number','ll_issued'],passed:['dl_issued','dl_number']}
export function Licence(){
  const q=useRead('/licence-cases')
  const {api}=useAuth()
  const {refresh,notify}=useLive()
  const [stage,filter]=useState('')
  const [edit,select]=useState(null)
  const [warning,warn]=useState('')
  const current=edit?.record
  const next=transition[current?.stage]
  const practice=useRead(edit?.kind==='test'?'/workspace/practice?enrollment='+current.enrollment_id:null)
  const close=()=>select(null)
  return <Load q={q}>{items=><>
    <div className="rowControls"><select className="field" aria-label="Licence filter" value={stage} onChange={e=>filter(e.target.value)}><option value="">All stages</option><option value="alerts">Expiry alerts ({items.filter(i=>i.expiry_status).length})</option>{[...new Set(items.map(i=>i.stage))].map(s=><option key={s} value={s}>{words(s)}</option>)}</select></div>
    {warning&&<div className="fault">{warning}</div>}
    <Sheet><Table labels={['Learner','Stage','Eligible from','Expiry','Action']} rows={items.filter(i=>!stage||(stage==='alerts'?i.expiry_status:i.stage===stage)).map(i=>[
      <button className="name" onClick={()=>select({record:i,kind:'history'})}>{i.learner_name}<small>Test history</small></button>,words(i.stage),date(i.eligible_on),<span className={i.expiry_status?'warn':''}>{date(i.expires_on)}</span>,
      transition[i.stage]?<button className="link" onClick={()=>select({record:i,kind:'advance'})}>{words(transition[i.stage][0])}</button>:i.eligible_for_rto?<button className="link" onClick={()=>select({record:i,kind:'test'})}>Book test</button>:<button className="link" onClick={()=>select({record:i,kind:'history'})}>View tests</button>
    ])}/></Sheet>
    {edit?.kind==='history'&&<Window title={current.learner_name} close={close}><TestHistory enrollment={current.enrollment_id}/></Window>}
    {edit?.kind==='advance'&&<Window title={words(next[0])} close={close} save={async f=>{
      if(f.ll_test_at)f.ll_test_at+=':00+05:30'
      await api.patch('/licence-cases/'+current.id,{...f,stage:next[0]});refresh();notify('Licence updated')
    }}>{next.slice(1).map(k=><Field key={k} label={words(k)} name={k} type={k==='ll_issued'?'date':k==='ll_test_at'?'datetime-local':'text'} required/>)}</Window>}
    {edit?.kind==='test'&&<Window title="Book driving test" close={close} disabled={!practice.data?.length} save={async f=>{
      const result=await api.post('/tests',{enrollment_id:current.enrollment_id,vehicle_id:+f.vehicle,starts_at:f.start+':00+05:30',ends_at:f.end+':00+05:30'})
      warn(result.payment_warning?'Outstanding fees · '+rupees(result.outstanding):'');refresh();notify('Driving test booked')
    }}>
      <Load q={practice}>{cars=>cars.length?<Field name="vehicle" label="Practised vehicle" options={cars.map(v=>({value:v.id,label:v.label}))}/>:<Empty>No eligible practice car</Empty>}</Load>
      <Field required name="start" type="datetime-local" label="Start · IST"/><Field required name="end" type="datetime-local" label="End · IST"/>
    </Window>}
  </>}</Load>
}
export function Fleet(){
  const q=useRead('/workspace/vehicles')
  const [vehicle,pick]=useState(null)
  const [filter,set]=useState('All')
  const [term,find]=useState('')
  const due=v=>v.due&&v.due<=day(Date.now()+30*86400000)
  return <Load q={q}>{items=>{
    const rows=items.filter(v=>(filter==='All'||(filter==='Due soon'?due(v):!v.active))&&(v.label+' '+v.plate).toLowerCase().includes(term.toLowerCase()))
    return <><div className="morning liveHero"><DrivingMap/><div className="kicker"><Car size={16}/>Fleet register</div><h2>{items.filter(v=>v.active).length} active vehicles</h2><p>{items.filter(due).length} due within 30 days or overdue</p></div>
      <div className="rowControls"><div className="seg">{['All','Due soon','Inactive'].map(k=><button key={k} aria-pressed={filter===k} onClick={()=>set(k)}>{k}</button>)}</div>
      <input aria-label="Search fleet" type="search" onChange={e=>find(e.target.value)} placeholder="Vehicle or plate"/>
      <Export name="fleet" rows={[['Vehicle','Plate','Active','Next due'],...rows.map(v=>[v.label,v.plate,v.active,v.due])]}/></div>
      <Sheet><Table labels={['Vehicle','Plate','Status','Bookings','Next due']} rows={rows.map(v=>[<button className="link" onClick={()=>pick(v)}>{v.label}</button>,v.plate,v.active?'Active':'Inactive',v.upcoming,date(v.due)])}/></Sheet>
      <div className="rowControls"/><FleetIssues/>
      {vehicle&&<Vehicle vehicle={vehicle} close={()=>pick(null)}/>}
    </>
  }}</Load>
}
