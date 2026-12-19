import {useRef,useState} from 'react'
import {Plus} from 'lucide-react'
import {useDesk,Table,Modal,Field,Sheet,Bill} from './shared'
import {person,courses,money,date,today,quota,active} from './data'
import {Booking} from './Schedule'

export function Signature({signed}){
  const ref=useRef()
  function point(e){
    const box=e.currentTarget.getBoundingClientRect()
    return [(e.clientX-box.left)*800/box.width,(e.clientY-box.top)*180/box.height]
  }
  return <div>
    <div className="line">Signature<button type="button" className="link" onClick={()=>{ref.current.getContext('2d').clearRect(0,0,800,180);signed.current=null}}>Clear</button></div>
    <canvas width="800" height="180" ref={ref} aria-label="Signature pad" onPointerDown={e=>{
      const c=e.currentTarget
      c.setPointerCapture(e.pointerId)
      const pen=c.getContext('2d')
      pen.lineWidth=3
      pen.lineCap='round'
      pen.beginPath()
      pen.moveTo(...point(e))
    }} onPointerMove={e=>{
      const c=e.currentTarget
      if(!c.hasPointerCapture(e.pointerId))return
      const pen=c.getContext('2d')
      pen.lineTo(...point(e))
      pen.stroke()
      signed.current=c
    }}/>
  </div>
}
export function Enquiries(){
  const {s,change}=useDesk()
  const [edit,open]=useState(null)
  const [tab,filter]=useState('Open')
  const signed=useRef(null)
  const [government,gov]=useState(0)
  const close=()=>{signed.current=null;gov(0);open(null)}
  const idx=edit?.i
  const lead=s.leads[idx]
  const draft=lead&&person(lead.name,lead.course)
  if(draft){draft.government=government;draft.billed+=government;draft.due+=government}
  const rows=s.leads.map((l,i)=>({...l,i})).filter(l=>tab==='All'||(tab==='Due today'?l.status==='Follow up'&&l.due<=today:!['Enrolled','Lost'].includes(l.status)))
  return <>
    <div className="rowControls"><select aria-label="Filter enquiries" className="field" value={tab} onChange={e=>filter(e.target.value)}>{['Open','Due today','All'].map(t=><option key={t}>{t}</option>)}</select>
      <button className="primary" onClick={()=>open({type:'new'})}><Plus size={16}/>New enquiry</button></div>
    <Sheet><Table labels={['Name','Course','Source','Follow-up','Stage','Action']} rows={rows.map(l=>[
      <b>{l.name}<small>{l.phone}</small></b>,l.course,l.source,date(l.due),l.status,
      !['Enrolled','Lost'].includes(l.status)&&<div className="inlineActions">
        {l.status==='Follow up'&&<button className="link" onClick={()=>change('Contacted '+l.name,u=>{u.leads[l.i].status='Contacted'})}>Mark contacted</button>}
        {!l.status.startsWith('Trial')&&<button className="link" onClick={()=>open({type:'trial',i:l.i})}>Trial</button>}
        <button className="link" onClick={()=>open({type:'enrol',i:l.i})}>Enrol</button>
        {l.status!=='Trial booked'&&<button className="link" onClick={()=>change('Closed enquiry · '+l.name,u=>{u.leads[l.i].status='Lost'})}>Mark lost</button>}
      </div>
    ])}/></Sheet>
    {edit?.type==='trial'&&<Booking lead={idx} kind="Trial" close={close}/>}
    {edit?.type==='new'&&<Modal title="New enquiry" wide close={close} onSave={f=>{
      if(!f.name.trim())return 'Enter a learner name.'
      return change('Enquiry · '+f.name,u=>{u.leads.unshift({...f,name:f.name.trim(),woman:!!f.woman,status:'Follow up'})})
    }}>
      <div className="fields">
        <Field label="Learner name" name="name" required maxLength={50}/>
        <Field label="Phone" name="phone" type="tel" pattern="[0-9]{10}" required placeholder="10 digits"/>
        <Field label="Course" name="course" options={Object.keys(courses)}/>
        <Field label="Source" name="source" options={['Call','Walk-in','WhatsApp']}/>
        <Field label="Licence" name="licence" options={['None','Learner','Permanent']}/>
        <Field label="Follow-up date" name="due" type="date" min={today} defaultValue={today} required/>
        <Field label="Pickup location" name="pickup" placeholder="School"/>
        <Field label="Preferred time" name="preferred" type="time"/>
      </div>
      <label className="check"><input type="checkbox" name="woman"/>Woman instructor</label>
    </Modal>}
    {edit?.type==='enrol'&&<Modal title="Enrol learner" wide close={close} submit="Confirm enrolment" onSave={f=>{
      if(!signed.current)return 'Sign the enrolment form.'
      if(lead.course==='Refresher'&&lead.licence!=='Permanent'&&!f.permanent)return 'Confirm a permanent licence.'
      const documents=[f.id,f.address,f.photo]
      if(documents.some(x=>!x.size||x.size>5*1024*1024))return 'Choose three non-empty files up to 5 MB each.'
      return change('Enrolled '+lead.name,u=>{
        u.leads[idx].status='Enrolled'
        u.people.push({...draft,phone:lead.phone,woman:lead.woman,pickup:lead.pickup,signature:signed.current.toDataURL('image/png'),documents:documents.map(x=>x.name),lead:idx})
        for(const b of u.bookings)if(b.lead===idx&&active(b))b.p=u.people.length-1
      })
    }}>
      <p>{lead.name} · {lead.phone} · {lead.course}</p>
      <small>Use sample documents only · 5 MB per file</small>
      {s.people.some(p=>p.phone===lead.phone)&&<p role="alert">An existing record has this phone. Check the name before creating a separate enrolment.</p>}
      <div className="fields">
        {['ID proof','Address proof','Photo'].map((k,i)=><Field label={k} key={k} name={['id','address','photo'][i]} type="file" accept={i===2?'image/*':'image/*,.pdf'} required/>)}
        {lead.course==='Car + Licence'&&<Field label="Government fee (₹)" type="number" min="0" max="10000" value={government} onChange={e=>gov(+e.target.value)}/>}
      </div>
      {lead.course==='Refresher'&&<label className="check"><input type="checkbox" name="permanent" required/>Permanent licence verified</label>}
      <Bill p={draft}/><Signature signed={signed}/>
    </Modal>}
  </>
}

export function Progress({p}){
  const {s}=useDesk()
  const learner=s.people[p]
  return <div className="flow">
    <Sheet title={learner.name}>
      <div className="inside"><div className="line"><b>{learner.course}</b><span>{learner.count} / {quota(learner)} lessons</span></div>
        <progress max={quota(learner)} value={learner.count}/>
        <p>{learner.stage} · Quiz {learner.quiz==null?'not taken':learner.quiz+'%'}</p>
        {['Hill start','Reverse parking','Steering'].map((n,i)=><div key={n} className="marks"><span>{n}</span>{[1,2,3,4,5].map(a=><i key={a} className={learner.scores[i]>=a?'hit':''}/>)}<b>{learner.scores[i]??'—'}/5</b></div>)}
      </div>
    </Sheet>
    <Sheet title="Learner history"><div className="inside timeline">
      {learner.history.map((h,i)=><p key={i}>{h}</p>)}
      {learner.lead!=null&&<p>Enquiry via {s.leads[learner.lead].source}</p>}
    </div></Sheet>
  </div>
}

export function Learners(){
  const {s,role}=useDesk()
  const [q,search]=useState('')
  const [selected,select]=useState(null)
  const list=s.people.map((p,i)=>({...p,i})).filter(p=>(p.name+' '+p.phone).toLowerCase().includes(q.trim().toLowerCase()))
  return <>
    <div className="rowControls"><input type="search" placeholder="Search by name or phone" aria-label="Search learners" value={q} onChange={e=>search(e.target.value)}/></div>
    <Sheet><Table labels={['Learner','Course','Progress','Licence','Quiz','']} rows={list.map(p=>[<b>{p.name}{role!=='instructor'&&<small>{p.phone}</small>}</b>,p.course,p.count+' / '+quota(p),p.stage,p.quiz==null?'Not assessed':p.quiz>=80?'Ready':'Practise',<button className="link" onClick={()=>select(p.i)}>View history</button>])}/></Sheet>
    {selected!=null&&<dialog className="wideDialog" ref={d=>{if(d&&!d.open)d.showModal()}} onCancel={()=>select(null)}><Progress p={selected}/><button className="secondary" onClick={()=>select(null)}>Close</button></dialog>}
  </>
}
export function Courses(){
  return <div className="desk courses">{Object.entries(courses).map(([name,[fee,n,len,desc]])=><Sheet key={name} title={name} action={<b>{money(fee)}</b>}><div className="inside"><b>{n} × {len} min</b><p>{desc}</p></div></Sheet>)}</div>
}
