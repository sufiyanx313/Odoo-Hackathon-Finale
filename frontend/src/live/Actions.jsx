import {useState} from 'react'
import {useAuth} from '../portal/Access'
import {useLive,useRead,Load,Window,Field,Table,Sheet,Export,Empty,words,stamp,rupees,date} from './common'
import {withIdempotency} from '../api/client'

export function Payment({bill,close}){
  const q=useRead('/invoices/'+bill.id)
  const {role,api}=useAuth()
  const {refresh,notify}=useLive()
  const [key]=useState(()=>crypto.randomUUID())
  const due=q.data?.bill.outstanding
  const save=async f=>{
    await api.post('/payments',{invoice_id:bill.id,amount:f.amount,method:f.method},withIdempotency(key))
    refresh();notify('Payment recorded')
  }
  return <Window title={bill.full_name} close={close} submit="Record payment" save={role!=='learner'&&+due>0?save:null}>
    <Load q={q}>{r=><><b>{r.bill.bill_no}</b><div className="bill">
      {['school','tax','government','total','paid','outstanding'].map(k=><div className="line" key={k}>{words(k)}<b>{rupees(r.bill[k])}</b></div>)}
      {r.payments.map(p=><small key={p.id}>{stamp(p.paid_at)} · {p.method.toUpperCase()} · {rupees(p.amount)}</small>)}</div>
      {role!=='learner'&&+due>0&&<div className="fields"><Field label="Amount received" type="number" required name="amount" min="0.01" step="0.01" max={due}/>
      <Field name="method" label="Method" options={['cash','card','upi'].map(value=>({value,label:value.toUpperCase()}))}/></div>}</>}</Load>
  </Window>
}
export function Extras(){
  const q=useRead('/workspace/extras')
  const [bill,set]=useState(null)
  const {api}=useAuth()
  const {notify,refresh}=useLive()
  return <Load q={q}>{rows=>rows.length>0&&<><div className="rowControls"><button className="secondary" onClick={()=>set(rows[0])}>Bill extra lessons · {rows.length}</button></div>
    {bill&&<Window title="Create invoice" submit="Issue invoice" close={()=>set(null)} save={async f=>{
      await api.post('/invoices/extras',{slot_id:+f.slot});refresh();notify('Invoice issued')
    }}><Field name="slot" label="Unbilled session" options={rows.map(r=>({value:r.slot_id,label:r.full_name+' · '+r.kind+' #'+r.slot_id+' · '+rupees(r.price)}))}/></Window>}</>}</Load>
}
export function Leave({close}){
  const q=useRead('/workspace/instructors')
  const {api}=useAuth()
  const {notify,refresh}=useLive()
  const [conflicts,set]=useState([])
  return <Window title="Instructor leave" close={close} wide submit="Confirm leave" disabled={!q.data?.length} save={async f=>{
    try{
      await api.post('/instructors/'+f.teacher+'/leave',{starts_at:f.start+':00+05:30',ends_at:f.end+':00+05:30',reason:f.reason,
        moves:conflicts.map(s=>({slot_id:s.id,instructor_id:+f['move'+s.id]}))})
      refresh();notify('Leave recorded')
    }catch(e){
      if(e.details?.bookings)set(old=>[...old.filter(o=>!e.details.bookings.some(b=>b.id===o.id)),...e.details.bookings])
      throw e
    }
  }}>
    <Load q={q}>{r=><Field label="Instructor" name="teacher" onChange={()=>set([])} options={r.map(i=>({value:i.id,label:i.full_name}))}/>}</Load>
    <div className="fields"><Field name="start" label="From · IST" type="datetime-local" onChange={()=>set([])} required/><Field name="end" label="Until · IST" onChange={()=>set([])} type="datetime-local" required/></div>
    <Field name="reason" label="Reason" maxLength={500} required/>
    {conflicts.map(b=><Field key={b.id} label={'Cover · '+stamp(b.starts_at)} name={'move'+b.id} required options={[{value:'',label:b.candidates.length?'Select replacement':'No replacement available'},...b.candidates.map(i=>({value:i.instructor_id,label:i.full_name}))]}/>)}
  </Window>
}
export function Payout({close}){
  const q=useRead('/payroll/dues')
  const {api}=useAuth()
  const {refresh,notify}=useLive()
  const [id,set]=useState('')
  const rows=(q.data||[]).filter(r=>r.instructor_id===+id)
  return <Window title="Record payout" close={close} disabled={!rows.length} submit="Record payout" save={async f=>{
    await api.post('/payroll/payouts',{slot_ids:rows.map(r=>r.slot_id),payment_ref:f.reference});refresh();notify('Payout recorded')
  }}>
    <Load q={q}>{r=>r.length?<Field label="Instructor" value={id} onChange={e=>set(e.target.value)} options={[{label:'Select instructor',value:''},...Array.from(new Map(r.map(i=>[i.instructor_id,i.instructor_name])),([value,label])=>({value,label}))]}/>:<Empty>All payouts settled</Empty>}</Load>
    {!!rows.length&&<><p>{rows.length} sessions · {rupees(rows.reduce((n,r)=>n+Number(r.payable),0))}</p><Field name="reference" label="Payment reference" required maxLength={120}/></>}
  </Window>
}
export function Vehicle({vehicle:v,close,onImpact}){
  const q=useRead('/vehicles?vehicle_id='+v.id)
  const [kind,set]=useState('')
  const {api}=useAuth()
  const {refresh,notify}=useLive()
  const breakdown=q.data?.events.find(e=>e.kind==='breakdown'&&!e.resolved_at)
  return <Window title={v.label+' · '+v.plate} wide close={close} submit={kind==='resolve'?'Confirm repair':'Record event'} save={!kind?null:async f=>{
    if(kind==='resolve'){
      await api.post('/vehicle-events/'+breakdown.id+'/resolve')
      onImpact(null)
    }else{
      const event=await api.post('/vehicle-events',{kind,vehicle_id:v.id,occurred_at:f.when?f.when+':00+05:30':null,due_on:f.due||null,details:f.details||null,amount:f.amount||'0'})
      if(kind==='breakdown')onImpact({...event,label:v.label})
    }
    notify('Vehicle updated');refresh()
  }}>
    <Load q={q}>{data=><>
      <Field label="Vehicle action" aria-label="Vehicle action" value={kind} onChange={e=>set(e.target.value)} options={[{label:'History',value:''},...[breakdown?'resolve':'breakdown','fine','fuel','service','repair','insurance','puc','registration'].map(value=>({label:value==='resolve'?'Resolve breakdown':words(value),value}))]}/>
      {kind&&kind!=='resolve'?<>
        <div className="fields"><Field type="datetime-local" name="when" label="Occurred · IST" required={kind==='fine'}/><Field type="date" name="due" label="Due date"/></div>
        <Field type="number" name="amount" label="Cost (₹)" min="0" step="0.01"/><Field label="Details" name="details"/>
      </>:kind==='resolve'?<p>Return this vehicle to service?</p>:<div className="eventList">{data.events.length?data.events.map(e=>
        <div key={e.id} className="eventRow">
          <div><b>{words(e.kind)}</b><small>{stamp(e.occurred_at)} IST</small></div>
          <strong>{rupees(e.amount)}</strong>
          {e.kind==='breakdown'&&<div className="eventState">
            <span className={e.resolved_at?'badge':'badge openEvent'}>{e.resolved_at?'Resolved':'Open'}</span>
            {e.resolved_at&&<small>Resolved on {stamp(e.resolved_at)} IST</small>}
          </div>}
          {e.details&&<p>{e.details}</p>}
        </div>):<Empty>No vehicle events yet</Empty>}</div>}
    </>}</Load>
  </Window>
}
export function BreakdownImpact({event,close}){
  const {reassigned,stranded}=event
  const total=reassigned.length+stranded.length
  return <Sheet title={event.label+' · Breakdown report'} action={<button className="link" onClick={close}>Dismiss</button>}>
    <div className="inside"><b>{total} affected {total===1?'booking':'bookings'}</b>
      <div className="badges"><span>{reassigned.length} reassigned</span><span className={stranded.length?'openEvent':''}>{stranded.length} stranded</span></div>
      {[...stranded,...reassigned].map(s=><p key={s.slot_id}>#{s.slot_id} · {stamp(s.starts_at)} · {s.vehicle_id===event.vehicle_id?'No replacement':s.vehicle_label}</p>)}
    </div>
  </Sheet>
}
export function FleetIssues(){
  const [type,set]=useState('stranded')
  const q=useRead('/fleet/'+type)
  return <Sheet title="Exceptions" action={<select value={type} aria-label="Fleet issues" onChange={e=>set(e.target.value)}><option value="stranded">Stranded lessons</option><option value="fines">Fine trace</option></select>}>
    <Load q={q}>{r=><Table empty={type==='stranded'?'All bookings have a vehicle. Reassigned bookings stay on the schedule.':'No fines recorded'} labels={['Vehicle','Time','Details']} rows={r.map(i=>[i.vehicle_label,stamp(i.occurred_at||i.starts_at),type==='fines'?(i.driver_name||'Unknown driver')+' · '+rupees(i.amount):words(i.kind)+' #'+i.slot_id])}/>}</Load>
  </Sheet>
}
export function DetailReport(){
  const [metric,set]=useState('billed')
  const [period,range]=useState('month')
  const q=useRead('/reports/'+metric+'?period='+period)
  const keys=Object.keys(q.data?.[0]||{})
  const rows=(q.data||[]).map(r=>keys.map(k=>r[k]??'—'))
  return <div className="reportDetail"><div className="rowControls">
    <select className="field" aria-label="Metric" value={metric} onChange={e=>set(e.target.value)}>{['billed','receipts','dues','fleet','payroll','conversion','firstPass'].map(k=><option key={k} value={k}>{k==='firstPass'?'First pass':words(k)}</option>)}</select>
    <select className="field" aria-label="Period" value={period} onChange={e=>range(e.target.value)}><option value="today">Today</option><option value="week">This week</option><option value="month">This month</option></select>
    {!!rows.length&&<Export name={metric} rows={[keys,...rows]}/>}</div><Sheet><Load q={q}><Table labels={keys.map(words)} rows={rows}/></Load></Sheet></div>
}
