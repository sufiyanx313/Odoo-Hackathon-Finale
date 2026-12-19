import {useState} from 'react'
import {BarChart,Bar,ResponsiveContainer,XAxis,YAxis,Tooltip,CartesianGrid} from 'recharts'
import {useDesk,Table,Modal,Field,Sheet,Bill,Export,More} from './shared'
import {today,plus,money,date,active,instructors,cover,subject,time} from './data'

export default function Reports(){
  const {s}=useDesk()
  const [period,set]=useState('Month')
  const start={Today:today,Week:plus(today,-2),Month:'2030-01-01'}[period]
  const payments=s.payments.filter(p=>p.day>=start)
  const data=Object.keys(Object.groupBy(s.people,p=>p.course)).map(course=>({
    course,received:payments.filter(r=>s.people[r.p].course===course).reduce((n,p)=>n+p.amount,0),
    billed:s.people.filter(p=>p.course===course&&p.joined>=start).reduce((n,p)=>n+p.billed,0)
  }))
  const attempts=s.people.filter(p=>p.attempts[0]?.day>=start)
  const ratio=(a,b)=>b?Math.round(a*100/b)+'%':'—'
  const conversion=ratio(s.leads.filter(l=>l.status==='Enrolled').length,s.leads.length)
  const pass=ratio(attempts.filter(p=>p.attempts[0].result==='Pass').length,attempts.length)
  const methods=['UPI','Card','Cash'].map(m=>[m,payments.filter(a=>a.method===m).reduce((n,p)=>n+p.amount,0)])
  const fleet=s.fleet.map(v=>[v.name,v.events.filter(e=>e.day>=start).reduce((a,e)=>a+e.cost,0),v.events.filter(e=>e.day>=start&&e.kind==='Breakdown').length])
  return <div className="flow">
    <div className="rowControls">
      <Field label="Period" value={period} onChange={e=>set(e.target.value)} options={['Today','Week','Month']}/>
      <span>{date(start)} – {date(today)}</span>
      <Export name={period} rows={[[period,start,today],['Course','Billed','Collected'],...data.map(x=>Object.values(x)),...methods,['Conversion',conversion],['First pass',pass],['Vehicle','Logged costs','Breakdowns'],...fleet]}/>
    </div>
    <div className="desk"><Sheet title="Collections by course"><div className="chartArea"><ResponsiveContainer width="100%" height={230}>
      <BarChart data={data} layout="vertical"><CartesianGrid horizontal={false} stroke="#e5ece8"/><XAxis type="number" tickFormatter={money} fontSize={11}/><YAxis type="category" dataKey="course" width={100} fontSize={12}/><Tooltip formatter={money}/><Bar dataKey="received" name="Collected" fill="#12765b" radius={[0,6,6,0]} barSize={26}/></BarChart>
    </ResponsiveContainer></div></Sheet>
    <Sheet title="School performance"><div className="inside bill">
      {methods.map(([m,n])=><div className="line" key={m}>{m}<b>{money(n)}</b></div>)}
      <div className="line">Enquiry conversion <b>{conversion}</b></div><div className="line">First-attempt pass rate <b>{pass}</b></div>
    </div></Sheet></div>
    <Sheet title="Income"><Table labels={['Course','Billed','Collected']} rows={data.map(d=>[d.course,money(d.billed),money(d.received)])}/></Sheet>
    <Sheet title="Fleet activity"><Table labels={['Vehicle','Logged costs','Breakdowns']} rows={fleet.map(([name,v,n])=>[name,money(v),n])}/></Sheet>
  </div>
}
