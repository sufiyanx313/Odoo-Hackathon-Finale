import {useState} from 'react'
import {useDesk,Table,Modal,Field,Sheet,Bill,Export,More} from './shared'
import {today,plus,money,date,active,instructors,cover,subject,time} from './data'

export function Fleet(){
  const {s,change}=useDesk()
  const [edit,open]=useState(null)
  const [kind,select]=useState('Fuel')
  const car=s.fleet[edit?.i]
  const stranded=s.bookings.filter(b=>active(b)&&s.fleet[b.v].down)
  const rows=s.fleet.map((v,i)=>[v.name,v.paper+' · '+date(v.due),money(v.cost),v.down?'Under repair':'Available',<div className="inlineActions">
    <button className="link" onClick={()=>open({i,type:'toggle'})}>{v.down?'Return to service':'Report breakdown'}</button>
    <button className="link" onClick={()=>open({i,type:'event'})}>Add event</button></div>])
  return <div className="flow">
    <Sheet title="Vehicle register"><Table labels={['Vehicle','Next deadline','Monthly cost','Status','Action']} rows={rows}/></Sheet>
    {stranded.length>0&&<Sheet title="Lessons needing cover"><Table labels={['Learner','Lesson','Vehicle']} rows={stranded.map(b=>[subject(s,b),date(b.day)+' · '+b.start,s.fleet[b.v].name])}/></Sheet>}
    <Sheet title="Vehicle history"><Table labels={['Vehicle','Event','Date','Cost','Driver trace']} rows={s.fleet.flatMap(v=>v.events.map(e=>[v.name,e.kind,date(e.day),money(e.cost),e.trace||'—']))} empty="No incidents or costs recorded this shift."/></Sheet>
    {edit&&<Modal title={car.name} close={()=>open(null)} onSave={f=>{
      const action=edit.type==='event'?kind:car.down?'Returned to service':'Breakdown'
      const affected=s.bookings.filter(b=>b.v===edit.i&&active(b))
      return change(car.name+' · '+action,u=>{
        const v=u.fleet[edit.i]
        const event={kind:action,day:f.day||today,cost:+f.cost||0}
        if(edit.type==='toggle'){
          v.down=!v.down
          if(v.down)for(const b of affected)cover(u,s.bookings.indexOf(b),'v')
        }else{
          v.cost+=event.cost
          if(f.due){v.paper=kind;v.due=f.due}
          if(kind==='Fine'){
            const matches=s.bookings.filter(b=>b.done&&b.minutes&&b.v===edit.i&&b.day===f.day&&time(b.start)<=time(f.at)&&time(f.at)<time(b.start)+b.minutes)
            event.trace=matches.length===1?subject(s,matches[0]):'Unknown · review log'
          }
        }
        v.events.unshift(event)
      },['owner','office','fleet',...(edit.type==='toggle'&&affected.some(b=>b.p===0)?['learner']:[]),...(affected.some(b=>b.t===0)?['instructor']:[])])
    }}>
      {edit.type==='event'?<>
        <Field label="Event" value={kind} onChange={e=>select(e.target.value)} options={['Fuel','Service','Insurance','Registration','PUC','Repair','Fine']}/>
        <Field type="date" label="Event date" name="day" defaultValue={today} max={today} required/>
        <Field label="Cost (₹)" type="number" name="cost" required min="0" max="1000000"/>
        {kind==='Fine'?<Field label="Violation time" name="at" required type="time"/>:!['Fuel','Repair'].includes(kind)&&<Field label="Next deadline" name="due" min={today} type="date"/>}
      </>:<p>{car.down?'Return this vehicle to service?':'Reassign open bookings to compatible vehicles. Flag any lesson without cover.'}</p>}
    </Modal>}
  </div>
}
export function Fees(){
  const {s,role,change}=useDesk()
  const [i,open]=useState(null)
  const own=role==='learner'
  const people=own?s.people.slice(0,1):s.people
  const p=people[i]
  const rows=people.map(a=>[a.name,a.billed,a.billed-a.due,a.due])
  const labels=['Learner','Billed','Received','Outstanding']
  const due=people.reduce((v,a)=>v+a.due,0)
  const paid=people.reduce((v,a)=>v+a.billed-a.due,0)
  return <div className="flow">
    <div className="rowControls"><h2>Collected {money(paid)}</h2><b>Due {money(due)}</b>
      {role==='owner'&&<More to="/owner/scale/leakage">Review collections</More>}
      {!own&&<Export name="fees" rows={[labels,...rows]}/>}</div>
    {own?<Sheet title={people[0].course}><div className="inside"><Bill p={people[0]}/></div></Sheet>:<Sheet><Table labels={[...labels,'Action']} rows={rows.map(([name,...numbers],j)=>[name,...numbers.map(money),<button className="link" onClick={()=>open(j)}>{people[j].due?'Record payment':'Settled'}</button>])}/></Sheet>}
    <Sheet title="Receipts"><Table labels={['Date','Learner','Method','Amount']} rows={s.payments.filter(a=>!own||a.p===0).map(a=>[date(a.day),s.people[a.p].name,a.method,money(a.amount)])}/></Sheet>
    {p&&<Modal title={p.name} close={()=>open(null)} submit={p.due?'Record payment':'Close'} onSave={f=>{
      if(!p.due)return
      const amount=Number(f.amount)
      if(!(amount>0&&amount<=p.due))return 'Check the payment amount.'
      return change(p.name+' · Payment recorded',u=>{
        u.people[i].due-=amount
        u.people[i].history.unshift('Paid '+money(amount)+' by '+f.method)
        u.payments.unshift({day:today,p:i,method:f.method,amount})
      },['office','owner',...(i===0?['learner']:[])])
    }}>
      <Bill p={p}/>
      {!!p.due&&<div className="fields"><Field label="Amount (₹)" type="number" min="1" max={p.due} required defaultValue={p.due} name="amount"/><Field label="Method" name="method" options={['UPI','Cash','Card']}/></div>}
    </Modal>}
  </div>
}
export function Payroll(){
  const {s,change}=useDesk()
  const [index,open]=useState(null)
  const entries=s.bookings.filter(b=>b.done&&b.minutes)
  const due=entries.filter(b=>b.t===index&&!b.ref)
  const amount=b=>Math.round(b.rate*b.minutes/60*100)/100
  return <div className="flow">
    <Sheet title="Instructor dues"><Table labels={['Instructor','Taught','Outstanding','']} rows={instructors.map((t,i)=>{
      const all=entries.filter(b=>b.t===i)
      const total=all.filter(b=>!b.ref).reduce((a,b)=>a+amount(b),0)
      return [t.name,all.reduce((a,b)=>a+b.minutes,0)+' min',money(total),total>0&&<button className="link" onClick={()=>open(i)}>Record payout</button>]
    })}/></Sheet>
    <Sheet title="Teaching log"><Table labels={['Instructor','Lesson','Rate','Amount','Reference']} rows={entries.map(b=>[instructors[b.t].name,date(b.day)+' · '+b.start,money(b.rate)+'/h',money(amount(b)),b.ref||'Unpaid'])} empty="Completed lessons will appear here."/></Sheet>
    {index!=null&&<Modal title={instructors[index].name} close={()=>open(null)} onSave={f=>{
      if(!f.ref.trim()||entries.some(b=>b.ref===f.ref.trim()))return 'Enter a unique reference.'
      return change('Payout recorded · '+instructors[index].name,u=>{due.forEach(b=>{u.bookings[s.bookings.indexOf(b)].ref=f.ref.trim()})},['owner',...(index===0?['instructor']:[])])
    }}><p>{money(due.reduce((a,b)=>a+amount(b),0))} · {due.length} lessons</p><Field label="Payment reference" required name="ref"/></Modal>}
  </div>
}
export function Inbox(){
  const {s,role,change}=useDesk()
  const messages=s.alerts.filter(a=>a.to.includes(role))
  return <Sheet title="Notifications" action={<button className="link" onClick={()=>change(null,u=>{
    u.alerts.filter(a=>a.to.includes(role)&&!a.seen?.includes(role)).forEach(a=>{a.seen=[...(a.seen||[]),role]})
  })}>Mark all read</button>}>
    <div className="inside timeline">{messages.map((a,i)=><p key={i} className={a.seen?.includes(role)?'read':''}>{a.message}</p>)}{!messages.length&&<p>No new notifications.</p>}</div>
  </Sheet>
}
