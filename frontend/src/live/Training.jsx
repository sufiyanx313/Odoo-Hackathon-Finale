import {Vehicle,FleetIssues,BreakdownImpact,Leave} from './Actions'
import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowRight,ChevronRight,CalendarDays,BookOpen,Car,ClipboardCheck} from 'lucide-react'
import {useAuth} from '../portal/Access'
import {Load,Sheet,Window,Field,Empty,Table,Jump,Export,useRead,useLive,day,date,stamp,clock,words,rupees} from './common'
import DrivingMap from '../features/DrivingMap'
import {SplitChart} from './Charts'

export function ScheduleLesson({initialDay}){
  const [open,toggle]=useState(false)
  return <><button className="primary" onClick={()=>toggle(true)}><CalendarDays size={16}/>Schedule lesson</button>
    {open&&<LessonPicker initialDay={initialDay} close={()=>toggle(false)}/>}</>
}
function LessonPicker({initialDay,close}){
  const [search,write]=useState('')
  const [term,find]=useState('')
  const [person,pick]=useState(null)
  const [course,choose]=useState(null)
  useEffect(()=>{
    const timer=setTimeout(()=>find(search.trim()),250)
    return ()=>clearTimeout(timer)
  },[search])
  const matches=useRead(!person&&term?'/learners?search='+encodeURIComponent(term):null)
  const progress=useRead(person?'/learners/'+person.id+'/progress':null)
  if(course)return <Booking enrollment={course.enrollment_id} initialDay={initialDay} context={person.full_name+' · '+course.course_name} close={close}/>
  return <Window title="Schedule lesson" close={close}>
    <Field label="Find learner" type="search" placeholder="Name or phone" value={search} onChange={e=>{write(e.target.value);pick(null)}}/>
    {!person&&term&&term===search.trim()&&<Load q={matches}>{list=>list.length?list.map(l=>
      <button type="button" className="jump" key={l.id} onClick={()=>pick(l)}><span>{l.full_name}<small>{l.phone}</small></span><ChevronRight size={16}/></button>
    ):<Empty>No matching learners</Empty>}</Load>}
    {person&&<><div className="line"><b>{person.full_name}</b><button type="button" className="link" onClick={()=>pick(null)}>Change</button></div>
      <Load q={progress}>{p=>p.course_balances.length?p.course_balances.map(b=>
        <button type="button" className="jump" key={b.enrollment_id} disabled={b.status!=='active'||!b.bookable} onClick={()=>choose(b)}>
          <span>{b.course_name}<small>{words(b.status)} · {b.bookable} available</small></span><ChevronRight size={16}/>
        </button>):<Empty>No course enrolments</Empty>}</Load></>}
  </Window>
}
export function Booking({enquiry,enrollment,slot,close,context,initialDay}){
  const {api}=useAuth()
  const {refresh,notify}=useLive()
  const [when,choose]=useState(initialDay||day())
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
    {context&&<p>{context}</p>}
    <Field label="Date" type="date" min={day()} value={when} onChange={e=>{choose(e.target.value);pick('');select(0)}}/>
    {when&&<Load q={q}>{items=>items.length?<div className="times">{items.map(t=><button type="button" aria-pressed={start===t.starts_at} key={t.starts_at} onClick={()=>{pick(t.starts_at);select(0)}}>{clock(t.starts_at)}</button>)}</div>:<Empty>No matching slots on this date</Empty>}</Load>}
    {choices.length>0&&<Field label="Instructor and vehicle" options={choices.map((o,i)=>({value:i,label:o.instructor_name+' · '+o.vehicle_label}))} value={pair} onChange={e=>select(+e.target.value)}/>}
    {!slot&&<Field name="pickup" label="Pickup address" placeholder="Leave blank for school pickup"/>}
  </Window>
}
export function Agenda(){
  const {api,role}=useAuth()
  const {notify,refresh}=useLive()
  const [filterDay,filter]=useState('')
  const q=useRead('/workspace/agenda'+(filterDay?'?date='+filterDay:''))
  const [edit,set]=useState(null)
  const [search,write]=useState('')
  const slot=edit?.slot
  const [leave,open]=useState(false)
  return <div className="flow">
    {role!=='learner'&&<div className="rowControls"><ScheduleLesson initialDay={filterDay}/><button className="secondary" onClick={()=>open(true)}>Instructor leave</button></div>}
    {leave&&<Leave close={()=>open(false)}/>}
    <Sheet title="Upcoming bookings" action={role!=='learner'&&<Link className="link" to={'/'+role+'/learners'}>Find learner</Link>}>
      <div className="inside rowControls">
        <input type="date" min={day()} aria-label="Booking date" value={filterDay} onChange={e=>filter(e.target.value)}/>
        {filterDay&&<button className="link" onClick={()=>filter('')}>All dates</button>}
        <input type="search" aria-label="Filter schedule" placeholder="Name, vehicle or date" onChange={e=>write(e.target.value)}/>
      </div>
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
function Journal({lessons}){
  const [skill,pick]=useState('')
  const options=[...new Set(lessons.flatMap(l=>l.skill_notes.map(n=>n.skill)))]
  const visible=lessons.filter(l=>!skill||l.skill_notes.some(n=>n.skill===skill))
  const scores=visible.map(l=>l.skill_notes.find(n=>n.skill===skill)?.score)
  const rows=lessons.map(l=>[stamp(l.starts_at),l.instructor_name,l.taught_minutes,l.remarks||'',...options.flatMap(k=>{
    const n=l.skill_notes.find(n=>n.skill===k)
    return [n?.score??'',n?.notes||'']
  })])
  const change=scores[0]-scores.at(-1)
  return <>
    <h2>Skill progress</h2>
    <div className="skillCards">{options.map(k=>{
      const history=lessons.flatMap(l=>l.skill_notes.filter(n=>n.skill===k))
      const latest=history[0].score
      const diff=latest-history.at(-1).score
      return <button type="button" key={k} aria-pressed={k===skill} onClick={()=>pick(skill===k?'':k)}>
        <span>{k}</span><strong>{latest}/5</strong>
        {history.length>1&&<small>Previous {history[1].score}/5 → Latest {latest}/5</small>}
        <div className="miniTrack">{history.slice(0,8).reverse().map((n,i)=><i key={i} style={{height:n.score*6}}/>)}</div>
        <small>{latest>=4?'Strength':latest===3?'Consistent':'Needs practice'} · {history.length===1?'First score':diff===0?'Stable':(diff>0?'+':'')+diff+' since first'}</small>
      </button>
    })}</div>
    {!lessons.length?<Empty>No completed lessons yet</Empty>:<div className="rowControls">
      <select className="field" aria-label="Compare skill" value={skill} onChange={e=>pick(e.target.value)}>
        <option value="">All skills</option>{options.map(s=><option key={s}>{s}</option>)}
      </select>
      <Export name="progress" label="Download progress CSV" rows={[[ 'Start (IST)','Instructor','Minutes','Remarks',...options.flatMap(k=>[k,k+' notes'])],...rows]}/>
    </div>}
    {skill&&<div className="trend">
      <b>{skill} · {scores[0]}/5</b>
      <small>{scores.length===1?'First assessment':(change>0?'+':'')+change+' since first assessment · '+scores.length+' scores'}</small>
      <div>{scores.slice(0,12).reverse().map((s,i,a)=><i key={i} style={{height:s*15}} title={stamp(visible[a.length-1-i].starts_at)+' · '+s+'/5'}>{s}</i>)}</div>
      <small>{date(visible[Math.min(11,visible.length-1)].starts_at)} – {date(visible[0].starts_at)}</small>
    </div>}
    <h2>Instructor feedback</h2>
    {!lessons.length&&<Empty>Feedback appears after your first lesson log.</Empty>}
    {visible.map((l,i)=><details className="journal" key={skill+l.slot_id} open={i===0}><summary>{stamp(l.starts_at)} · {l.instructor_name}<ChevronRight size={15}/></summary>
      <small>{l.taught_minutes} minutes · {words(l.kind)}</small>
      {l.remarks?.split('\n').map((line,j)=>{
        const [heading,...text]=line.split(' — ')
        return <p key={j}>{text.length?<><b>{heading}</b> · {text.join(' — ')}</>:line}</p>
      })}
      {l.skill_notes.map(s=><div key={s.skill}><div className="marks"><span>{s.skill}</span>{[1,2,3,4,5].map(j=><i key={j} className={j<=s.score?'hit':''}/>)}<b>{s.score}/5</b></div><small>{s.notes}</small></div>)}
    </details>)}
  </>
}
export function Progress({id,licences}){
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
        {role!=='instructor'&&(licences?licences.some(c=>c.enrollment_id===b.enrollment_id):/licence/i.test(b.course_name))&&<button className="link" onClick={()=>view(b.enrollment_id)}>Test history</button>}
        {role==='learner'&&licences?.some(c=>c.enrollment_id===b.enrollment_id&&c.review_due)&&<button className="primary" onClick={()=>view(b.enrollment_id)}>Rate course</button>}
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
      <div className={parent?'flow':'desk'}><Sheet title={current.full_name}><Progress key={current.learner_id} id={current.learner_id} licences={current.licences}/></Sheet>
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
    {r.review?.submitted&&role==='learner'&&<p className="success">Course review submitted</p>}
    {r.review&&!r.review.submitted&&role==='learner'&&<>
      <h2>Rate your course</h2>
      <div className="times">{[1,2,3,4,5].map(n=><button type="button" key={n} aria-pressed={n===stars} onClick={()=>rate(n)}>{n} / 5</button>)}</div>
      <label>Feedback<textarea value={feedback} onChange={e=>write(e.target.value)} maxLength={1000}/></label>
      <button type="button" disabled={busy||q.pending||!stars} className="secondary" onClick={()=>post('/reviews',{enrollment_id:enrollment,stars,feedback:feedback.trim()||null})}>Submit review</button>
    </>}
    {error&&<div role="alert" className="fault">{error}</div>}
  </div>}</Load>
}
const transition={documents:['ll_applied','application_ref'],ll_applied:['ll_test','ll_test_at'],ll_test:['ll_issued','ll_number','ll_issued'],passed:['dl_issued','dl_number']}
export function Licence(){
  const q=useRead('/licence-cases')
  const pending=useRead('/workspace/agenda?view=results')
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
    <Sheet title="Pending results" action={<span className="badge">RTO</span>}>
      <Load q={pending}>{tests=>tests.length?tests.map(t=>
        <button className="jump" key={t.id} onClick={()=>select({record:t,kind:'history'})}>
          <span><b>{t.learner_name}</b><small>{stamp(t.ends_at)} · {t.vehicle}</small></span>
          <b className="link">Record pass / fail</b><ChevronRight size={16}/>
        </button>):<Empty>No results due. Tests appear here after their scheduled end time.</Empty>}</Load>
    </Sheet>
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
  const [impact,report]=useState(null)
  const [filter,set]=useState('All')
  const [term,find]=useState('')
  const due=v=>v.due&&v.due<=day(Date.now()+30*86400000)
  return <Load q={q}>{items=>{
    const rows=items.filter(v=>(filter==='All'||(filter==='Due soon'?due(v):!v.active))&&(v.label+' '+v.plate).toLowerCase().includes(term.toLowerCase()))
    return <><div className="morning liveHero"><DrivingMap/><div className="kicker"><Car size={16}/>Fleet register</div><h2>{items.filter(v=>v.active).length} active vehicles</h2><p>{items.filter(due).length} due within 30 days or overdue</p></div>
      <div className="rowControls"><div className="seg">{['All','Due soon','Inactive'].map(k=><button key={k} aria-pressed={filter===k} onClick={()=>set(k)}>{k}</button>)}</div>
      <input aria-label="Search fleet" type="search" onChange={e=>find(e.target.value)} placeholder="Vehicle or plate"/>
      <Export name="fleet" rows={[['Vehicle','Plate','Active','Next due'],...rows.map(v=>[v.label,v.plate,v.active,v.due])]}/></div>
      {impact&&<BreakdownImpact event={impact} close={()=>report(null)}/>}
      <Sheet><SplitChart title="Fleet availability" items={[['Active',items.filter(v=>v.active).length],['Inactive',items.filter(v=>!v.active).length]]}/></Sheet>
      <Sheet><Table labels={['Vehicle','Plate','Status','Bookings','Next due']} rows={rows.map(v=>[<button className="link" onClick={()=>pick(v)}>{v.label}</button>,v.plate,v.active?'Active':'Inactive',v.upcoming,date(v.due)])}/></Sheet>
      <div className="rowControls"/><FleetIssues/>
      {vehicle&&<Vehicle vehicle={vehicle} close={()=>pick(null)} onImpact={report}/>}
    </>
  }}</Load>
}
