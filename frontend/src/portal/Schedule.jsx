import {useState} from 'react'
import {CalendarDays,Plus} from 'lucide-react'
import {useDesk,Table,Modal,Field,Sheet} from './shared'
import {active,ahead,bookable,conflict,cover,date,duration,expiry,fmt,instructors,plus,quota,recipients,subject,time,today,vehicleType} from './data'

export function Booking({close,index,lead,person=0,kind='Lesson',day=today}){
  const {s,change,role}=useDesk()
  const old=s.bookings[index]
  const [p,pick]=useState(old?.p??person)
  const trial=lead!=null
  const who=trial?s.leads[lead]:s.people[p]
  const type=vehicleType(who)
  const [when,setDay]=useState(old?.day??day)
  const [start,setStart]=useState(old?.start??'10:30')
  const [woman,prefer]=useState(false)
  const [pickup,setPickup]=useState(old?.pickup??who.pickup??'')
  const choices=instructors.map((x,i)=>({label:x.name,value:i})).filter(o=>instructors[o.value].vehicle===type&&(!(who.woman||woman)||instructors[o.value].woman))
  const vehicles=s.fleet.flatMap((x,i)=>!x.down&&x.name.startsWith(type)&&(kind!=='RTO'||who.practice.includes(i))?[{label:x.name,value:i}]:[])
  const [teacher,setTeacher]=useState(old?.t)
  const [car,setCar]=useState(old?.v)
  const t=choices.find(o=>o.value===teacher)?.value??choices[0]?.value
  const v=vehicles.find(o=>o.value===car)?.value??vehicles[0]?.value
  const len=kind==='Trial'?(type==='Car'?45:30):duration(who)
  const b={day:when,start,len,t,v,p:trial?null:p,lead,kind,pickup}
  function issue(slot){
    if(!when||when<today||!slot.start||ahead(slot)<=0)return 'Choose a future time.'
    if(t==null||v==null)return 'No compatible instructor or vehicle.'
    if(kind==='Lesson'&&!old&&bookable(s,p)<1)return 'No course lessons left to book.'
    if(kind==='RTO'&&(!who.ll||when<plus(who.ll,30)||when>expiry(who.ll)))return 'Pick a day within the licence window.'
    if(kind==='Trial'&&who.status==='Trial booked')return 'This trial is already booked.'
    return conflict(s,slot,index)
  }
  const slots=Array.from({length:56},(_,i)=>fmt(360+i*15)).filter(start=>!issue({...b,start}))
  return <Modal title={old?'Move lesson':kind==='Trial'?'Book trial':kind==='RTO'?'Book RTO test':'Book lesson'} close={close} wide onSave={()=>{
    const problem=issue(b)
    if(problem)return problem
    return change(subject(s,b)+' · '+kind+' '+(old?'moved':'booked')+' for '+date(when)+' at '+start,u=>{
      if(old)u.bookings[index]=b
      else u.bookings.push(b)
      if(trial)u.leads[lead].status='Trial booked'
      else{
        const target=u.people[p]
        target.history.unshift(kind+' · '+date(when)+' at '+start)
        if(kind==='RTO')target.stage='Test booked'
        if(kind==='Extra'){target.billed+=450;target.due+=450}
      }
    },recipients(b))
  }}>
    <div className="fields">
      {!trial&&!old&&role!=='learner'&&kind==='Lesson'?<Field label="Learner" options={s.people.map((x,i)=>({label:x.name,value:i}))} value={p} onChange={e=>{pick(+e.target.value);setPickup(s.people[+e.target.value].pickup||'')}}/>:<p>{who.name} · {len} min</p>}
      <Field label="Date" type="date" min={today} required value={when} onChange={e=>setDay(e.target.value)}/>
      <Field label="Instructor" options={choices} value={t??''} onChange={e=>setTeacher(+e.target.value)}/>
      <Field label="Vehicle" options={vehicles} value={v??''} onChange={e=>setCar(+e.target.value)}/>
      <Field label="Start time" type="time" required value={start} onChange={e=>setStart(e.target.value)}/>
      <Field label="Pickup" placeholder="At school" value={pickup} onChange={e=>setPickup(e.target.value)}/>
    </div>
    <label className="check"><input type="checkbox" disabled={!!who.woman} checked={!!who.woman||woman} onChange={e=>prefer(e.target.checked)}/>Woman instructor</label>
    <small>Available times · {len} min{kind==='Extra'?' · ₹450 added to invoice':''}</small>
    <div className="times">{slots.map(slot=><button type="button" key={slot} aria-pressed={slot===start} onClick={()=>setStart(slot)}>{slot}</button>)}{!slots.length&&<p>No available times for this selection.</p>}</div>
  </Modal>
}
export function Schedule(){
  const {s,change,role}=useDesk()
  const [day,setDay]=useState(today)
  const [edit,open]=useState(null)
  const close=()=>open(null)
  const office=['office','owner'].includes(role)
  const rows=s.bookings.map((b,i)=>({...b,i})).filter(b=>b.day===day&&(role!=='learner'||b.p===0)&&(role!=='instructor'||b.t===0)).sort((a,b)=>time(a.start)-time(b.start))
  const b=s.bookings[edit?.i]
  const canBook=office||role==='learner'
  const detail=role==='learner'?s.people[0]:null
  const allowExtra=detail&&(detail.stage==='Retest'||detail.count>=quota(detail))&&detail.course!=='Refresher'
  return <>
    {detail&&<Sheet title={detail.course}><div className="balance"><b>{quota(detail)-detail.count} remaining</b><span>{bookable(s,0)} available to book</span>
      {allowExtra&&<button className="link" onClick={()=>open({type:'book',kind:'Extra'})}>Extra lesson · ₹450</button>}</div></Sheet>}
    <div className="rowControls">
      <CalendarDays size={18}/><input aria-label="Schedule date" type="date" value={day} onChange={e=>setDay(e.target.value||today)}/>
      <button className="link" onClick={()=>setDay(today)}>Today</button>
      {office&&<button className="secondary" onClick={()=>open({type:'leave'})}>Instructor leave</button>}
      {canBook&&<button className="primary" onClick={()=>open({type:'book'})}><Plus size={16}/>Book lesson</button>}
    </div>
    <Sheet title={date(day)}><Table labels={['Time','Learner','Type','Instructor','Vehicle','Pickup','Status / action']} rows={rows.map(l=>{
      const problem=s.fleet[l.v].down
      return [l.start,subject(s,l),l.kind,instructors[l.t].name,s.fleet[l.v].name,l.pickup||'School',
        l.cancelled?l.late?'Late cancel':'Cancelled':l.done?'Completed':problem?'Needs cover':
        <div className="inlineActions">
          {role==='instructor'&&ahead(l)+l.len<=0&&l.kind!=='RTO'?<button className="link" onClick={()=>open({type:'complete',i:l.i})}>Complete</button>:
            canBook&&ahead(l)>0&&l.kind==='Lesson'?<>
              {ahead(l)>=180&&<button className="link" onClick={()=>open({type:'book',i:l.i})}>Move</button>}
              <button className="link" onClick={()=>open({type:'cancel',i:l.i})}>Cancel</button></>:ahead(l)+l.len<=0?'Awaiting log':'Booked'}
        </div>]
    })}/></Sheet>
    {s.leave.filter(l=>l.day===day&&(office||role==='instructor'&&l.t===0)).map(l=><p key={l.t}>{instructors[l.t].name} · On leave</p>)}
    {edit?.type==='book'&&<Booking close={close} index={edit.i} day={day} kind={edit.kind}/>}
    {edit?.type==='cancel'&&<Modal title="Cancel lesson" close={close} submit="Confirm cancellation" onSave={()=>change(subject(s,b)+' · Lesson cancelled at '+b.start,u=>{
      const item=u.bookings[edit.i]
      item.cancelled=true
      item.late=ahead(b)<180
      if(item.late)u.people[b.p].count++
      u.people[b.p].history.unshift('Cancelled · '+b.start+(item.late?' · credit used':''))
    },recipients(b))}><p>{ahead(b)<180?'Less than 3 hours left. This uses one lesson credit.':'Your lesson credit will be restored.'}</p></Modal>}
    {edit?.type==='complete'&&<Modal title="Complete lesson" close={close} submit="Save lesson log" onSave={f=>{
      if(!f.note.trim())return 'Enter a lesson note.'
      return change(subject(s,b)+' · '+b.kind+' completed at '+b.start,u=>{
        Object.assign(u.bookings[edit.i],{done:true,minutes:+f.minutes,note:f.note,rate:instructors[b.t].rate,scores:[+f.hill,+f.parking,+f.steering]})
        if(b.kind==='Trial'){u.leads[b.lead].status='Trial complete';return}
        const person=u.people[b.p]
        if(b.kind==='Lesson')person.count++
        person.scores=u.bookings[edit.i].scores
        person.practice=[...new Set([...person.practice,b.v])]
        person.history.unshift(date(day)+' · '+f.minutes+' min · '+f.note)
      },[...recipients(b),...(b.p===0?['parent']:[])])
    }}>
      <p>{subject(s,b)} · {b.start}</p>
      <div className="fields">{[['Minutes taught','minutes',b.len],['Hill start','hill',5],['Reverse parking','parking',5],['Steering','steering',5]].map(([label,name,max])=><Field key={name} label={label} name={name} type="number" min="1" max={max} required defaultValue={name==='minutes'?max:3}/>)}</div>
      <label>Instructor remarks<textarea name="note" required maxLength={300}/></label>
    </Modal>}
    {edit?.type==='leave'&&<Modal title="Instructor leave" close={close} onSave={f=>{
      const t=+f.t
      if(s.leave.some(l=>l.day===f.day&&l.t===t))return 'Leave already recorded.'
      const people=s.bookings.filter(b=>b.day===f.day&&b.t===t&&active(b))
      return change(instructors[t].name+' · Leave and schedule changes on '+date(f.day),u=>{
        for(const b of people){
          if(!cover(u,s.bookings.indexOf(b),'t'))return 'No cover at '+b.start+'. Nothing changed.'
        }
        u.leave.push({t,day:f.day})
      },['owner','office',...(people.some(b=>b.p===0)?['learner']:[]),'instructor'])
    }}>
      <Field label="Instructor" name="t" options={instructors.map((x,i)=>({label:x.name,value:i}))}/>
      <Field label="Day" name="day" type="date" required min={today} defaultValue={day}/>
      <p>Reassign open bookings before recording a full day of leave.</p>
    </Modal>}
  </>
}

