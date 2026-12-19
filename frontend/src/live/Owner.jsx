import {Payout,DetailReport} from './Actions'
import {useState} from 'react'
import {Link} from 'react-router-dom'
import {Sheet,Table,Load,Empty,Export,day,rupees,stamp,words,useRead} from './common'

function Bars({title,items=[]}){
  const peak=Math.max(1,...items.map(r=>Number(r.amount)))
  return <Sheet title={title} action={<Export name={title} rows={[[title,'Amount'],...items.map(r=>[r.name,r.amount])]}/>}>
    {items.length?<div className="inside">{items.map(r=><div className="metricBar" key={r.name}><b>{r.name}</b><span>{rupees(r.amount)}</span>
      <div><i style={{width:(100*r.amount/peak)+'%'}}/></div></div>)}</div>:<Empty>No transactions during this period</Empty>}
  </Sheet>
}
export function Reports(){
  const [days,set]=useState(30)
  const q=useRead('/workspace/reports?days='+days)
  const sum=a=>rupees(a.reduce((s,r)=>s+Number(r.amount),0))
  const rate=(a,b)=>Number(b)?Math.round(a/b*100)+'%':'—'
  return <><div className="seg">{[1,7,30].map(n=><button key={n} aria-pressed={n===days} onClick={()=>set(n)}>{n===1?'Today':n+' days'}</button>)}</div>
    <Load q={q}>{s=><>
      <div className="figures">{[[sum(s.courses||[]),'Collections'],[sum(s.fleet||[]),'Vehicle expenses'],[rate(s.converted,s.enquiries),'Enquiry conversion'],[rate(s.passed,s.attempts),'First-test pass rate']].map(([v,k])=><div key={k}><span>{k}</span><strong>{v}</strong></div>)}</div>
      <div className="desk courses"><Bars title="Collections by course" items={s.courses||[]}/><Bars title="Vehicle expenses" items={s.fleet||[]}/></div>
    </>}</Load><DetailReport/>
  </>
}
export function Payroll(){
  const [pay,set]=useState(false)
  const q=useRead('/workspace/payroll')
  const labels=['Instructor','Minutes taught','Earned','Paid','Due']
  return <><div className="rowControls"><button className="primary" onClick={()=>set(true)}>Record payout</button></div>{pay&&<Payout close={()=>set(false)}/>}<Load q={q}>{items=><Sheet title="Teaching payouts" action={<Export name="payroll" rows={[labels,...items.map(r=>[r.full_name,r.minutes,r.total,r.paid,r.due])]}/>}>
    <Table labels={labels} rows={items.map(r=>[r.full_name,r.minutes,rupees(r.total),rupees(r.paid),rupees(r.due)])}/>
  </Sheet>}</Load></>
}
export function History(){
  const q=useRead('/workspace/history')
  const [text,set]=useState('')
  return <Load q={q}>{items=><Sheet title="Recent changes">
    <div className="inside"><input type="search" aria-label="Search audit records" placeholder="Role, action or record" onChange={e=>set(e.target.value.toLowerCase())}/></div>
    <Table labels={['Time · IST','Actor','Action','Record','Rule']} rows={items.filter(i=>[i.actor_role,i.action,i.entity_type,i.entity_id].join(' ').toLowerCase().includes(text)).map(i=>[stamp(i.created_at),words(i.actor_role||'System'),words(i.action),words(i.entity_type)+' #'+i.entity_id,i.rule_version||'—'])}/>
  </Sheet>}</Load>
}
export function Shift(){
  const [when,set]=useState(day(Date.now()+86400000))
  const q=useRead('/workspace/shift?date='+when)
  return <div className="flow">
    <div className="rowControls"><input type="date" aria-label="Shift date" min={day(Date.now()+86400000)} value={when} onChange={e=>{if(e.target.value>day())set(e.target.value)}}/>
      <Link className="link" to="/owner/scale/workload">Simulate workload</Link></div>
    <Load q={q}>{s=><Sheet title="Morning shift · 06:00–12:00 IST">
      <div className="inside"><p>Car-qualified instructors · Review loads at {s.threshold}% or above.</p>
        {s.rows.length?s.rows.map(i=><div key={i.instructorId} className={'metricBar '+(i.overloaded?'warn':'')}>
          <b>{i.name}</b><span>{i.minutes} / {i.capacity} min · {i.capacity?Math.round(i.bookedPercent)+'%':'Unavailable'}</span>
          <div><i style={{width:Math.min(100,i.bookedPercent||0)+'%'}}/></div>
        </div>):<Empty>No scheduled shifts on this date</Empty>}
      </div>
    </Sheet>}</Load>
  </div>
}
