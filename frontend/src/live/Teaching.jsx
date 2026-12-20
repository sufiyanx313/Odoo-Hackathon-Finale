import {useState} from 'react'
import {Link} from 'react-router-dom'
import {ChevronRight} from 'lucide-react'
import {useAuth} from '../portal/Access'
import {Load,Sheet,Window,Field,Empty,useRead,useLive,day,date,clock,words} from './common'
import DrivingMap from '../features/DrivingMap'
import {Progress} from './Training'
import {WeekChart} from './Charts'

const duration=minutes=>Math.floor(minutes/60)+'h '+minutes%60+'m'
function TeachingTotals({when,set}){
  const summary=useRead('/workspace/me')
  return <Load q={summary}>{days=>{
    const month=when.slice(0,7)
    const total=(rows,key)=>rows.reduce((n,d)=>n+d[key],0)
    const selected=days.filter(d=>d.day.startsWith(month))
    const pending=days.filter(d=>d.pending)
    const upcoming=days.find(d=>d.upcoming)
    return <Sheet>
      <div className="teachingStats">
        <div><small>{date(when).replace(/^\d+ /,'')} · Taught</small><strong>{duration(total(selected,'minutes'))}</strong></div>
        <div><small>Completed in {date(when).split(' ')[1]}</small><strong>{total(selected,'completed')}</strong></div>
        <div><small>Total taught</small><strong>{duration(total(days,'minutes'))}</strong></div>
        <div><small>Total completed</small><strong>{total(days,'completed')}</strong></div>
      </div>
      <WeekChart end={when} items={days.map(d=>({d:d.day,total:d.minutes}))} unit="min taught" choose={set}/>
      {pending.length>0&&<div className="dayLinks"><b>Logs due · {total(pending,'pending')}</b>
        {pending.map(d=><button className="badge" key={d.day} aria-pressed={d.day===when} onClick={()=>set(d.day)}>{date(d.day)} · {d.pending}</button>)}
      </div>}
      {upcoming&&upcoming.day!==when&&<button className="jump" onClick={()=>set(upcoming.day)}>Next teaching day · {date(upcoming.day)}<ChevronRight size={16}/></button>}
    </Sheet>
  }}</Load>
}

const skills=['Steering','Reverse parking','Hill start','Balance']
const grades=['Needs support','Developing','Consistent','Strong','Independent']
const options=[{value:'',label:'Not assessed'},...grades.map((label,i)=>({label:(i+1)+' · '+label,value:i+1}))]
const prompts=['Practice covered','Performance','Strengths','Areas for improvement','Next lesson']
function LessonLog({slot,close}){
  const {api}=useAuth()
  const {notify,refresh}=useLive()
  const [scores,score]=useState({})
  const max=Math.floor((Date.parse(slot.ends_at)-Date.parse(slot.starts_at))/60000)
  async function save(f){
    const notes=skills.filter(k=>scores[k]).map(skill=>({skill,score:+scores[skill],notes:f[skill+' note']?.trim()||null}))
    if(!notes.length)throw Error('Assess at least one skill.')
    if(prompts.slice(0,4).some(k=>!f[k].trim()))throw Error('Complete the lesson feedback before saving.')
    const remarks=prompts.filter(k=>f[k].trim()).map(k=>k+' — '+f[k].trim()).join('\n')
    const timestamp=(date,t)=>day(date)+'T'+t+':00+05:30'
    const driving=slot.vehicle_id?{started_at:timestamp(slot.starts_at,f.start),ended_at:timestamp(slot.ends_at,f.end)}:null
    if(driving){
      const start=Date.parse(driving.started_at),end=Date.parse(driving.ended_at)
      if(start<Date.parse(slot.starts_at)||end>Date.parse(slot.ends_at)||end<=start||end-start>+f.minutes*60000)
        throw Error('Driving must fit within the lesson and cannot exceed taught minutes.')
    }
    await api.post('/slots/'+slot.id+'/complete',{taught_minutes:+f.minutes,remarks,skill_notes:notes,driving_log:driving})
    refresh();notify('Progress updated')
  }
  return <Window wide title={'Lesson · '+slot.learner_name} close={close} submit="Save lesson log" save={save}>
    <p>{date(slot.starts_at)} · {clock(slot.starts_at)} – {clock(slot.ends_at)} IST</p>
    <Field type="number" required name="minutes" min="1" max={max} label="Minutes taught" defaultValue={max}/>
    {slot.vehicle_id&&<div className="fields"><Field type="time" name="start" required label="Driving start" defaultValue={clock(slot.starts_at)}/><Field type="time" name="end" required label="Driving end" defaultValue={clock(slot.ends_at)}/></div>}
    <h3>Skills practised</h3>
    {skills.map(k=><div key={k} className="fields">
      <Field label={k} name={k} options={options} value={scores[k]||''} onChange={e=>score({...scores,[k]:e.target.value})}/>
      {scores[k]&&<Field label={k+' note'} name={k+' note'} placeholder="Optional observation"/>}
    </div>)}
    <h3>Instructor feedback</h3>
    {prompts.map((k,i)=><label key={k}>{k}{i===4?' (optional)':''}<textarea name={k} required={i<4} rows="2" maxLength={600}/></label>)}
  </Window>
}

export function Instructor(){
  const [when,set]=useState(day())
  const [slot,select]=useState(null)
  const [learner,view]=useState(null)
  const q=useRead('/slots?date='+when)
  return <div className="flow">
    <div className="rowControls"><input aria-label="Teaching date" type="date" value={when} onChange={e=>set(e.target.value||day())}/><button className="secondary" onClick={()=>set(day())}>Today</button><Link className="primary" to="/instructor/learners">Learner records</Link></div>
    <Load q={q}>{items=>{
      const completed=items.filter(s=>s.status==='completed')
      const next=items.find(s=>s.status==='booked'&&Date.parse(s.ends_at)>Date.now())
      return <div className="morning liveHero"><DrivingMap/><div className="kicker">Teaching schedule · {date(when)}</div>
        <h2>{next?clock(next.starts_at)+' · '+next.learner_name:completed.length+' of '+items.length+' completed'}</h2>
        <p>{duration(completed.reduce((n,s)=>n+Number(s.taught_minutes),0))} taught · {items.length-completed.length} open lessons</p></div>
    }}</Load>
    <TeachingTotals when={when} set={set}/>
    <Sheet title={date(when)}><Load q={q}>{items=>items.length?items.map(s=>
      <div className="jump lessonRow" key={s.id}><b>{clock(s.starts_at)}</b>
        <button className="name" onClick={()=>view(s)}>{s.learner_name}<small>{words(s.kind)} · until {clock(s.ends_at)}</small><small>View progress</small></button>
        {s.status==='booked'&&Date.parse(s.ends_at)<=Date.now()?<button className="secondary" onClick={()=>select(s)}>Complete</button>:<span className="badge">{s.status==='completed'?s.taught_minutes+' min taught':words(s.status)}</span>}
      </div>):<Empty>No assigned lessons on this day</Empty>}</Load>
    </Sheet>
    {slot&&<LessonLog slot={slot} close={()=>select(null)}/>}
    {learner&&<Window wide title={learner.learner_name} close={()=>view(null)}><Progress id={learner.learner_id}/></Window>}
  </div>
}
