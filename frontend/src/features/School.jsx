import {Link} from 'react-router-dom'
import {ArrowRight,Clock3,ChevronRight,Plus} from 'lucide-react'
import DrivingMap from './DrivingMap'
import {useDesk,Table,Sheet,More} from '../portal/shared'
import {active,date,today,subject,instructors,quota,bookable,money,ahead,plus} from '../portal/data'
import {labels} from '../portal/Access'
import {Enquiries,Learners,Progress,Courses} from '../portal/Intake'
import {Schedule} from '../portal/Schedule'
import {Quiz,Licence} from '../portal/Licence'
import {Fees,Fleet,Payroll,Inbox} from '../portal/Operations'
import {lazy,Suspense} from 'react'
const Reports=lazy(()=>import('../portal/Reports'))

const screens={schedule:Schedule,enquiries:Enquiries,learners:Learners,progress:()=> <Progress p={0}/>,courses:Courses,quiz:Quiz,licence:Licence,fees:Fees,fleet:Fleet,payroll:Payroll,reports:Reports,inbox:Inbox}
const headings={owner:'School overview',office:'Front desk',instructor:'My teaching day',learner:'My driving course',parent:'Learner overview',fleet:'Fleet overview'}
function Overview(){
  const {s,role}=useDesk()
  const path=k=>'/'+role+'/'+k
  const rows=s.bookings.filter(b=>active(b)&&b.day===today&&(role!=='instructor'||b.t===0)&&(role!=='learner'||b.p===0)).sort((a,b)=>a.start.localeCompare(b.start))
  const next=rows.find(b=>ahead(b)>0&&!s.fleet[b.v].down)
  const due=s.leads.filter(l=>l.status==='Follow up'&&l.due<=today)
  const fleet=s.fleet.filter(v=>!v.down)
  const p=s.people[0]
  const staff=['owner','office'].includes(role)
  const isFleet=role==='fleet'
  const personal=role==='parent'||role==='learner'
  const focus=personal?p.name:isFleet?fleet.length+' vehicles available':next?subject(s,next):'Schedule clear'
  const go=role==='parent'?'progress':isFleet?'fleet':'schedule'
  const metrics=staff?[[rows.length,'Open lessons','schedule'],[due.length,'Follow-ups due','enquiries'],[s.people.length,'Learners','learners'],[money(s.people.reduce((n,a)=>n+a.due,0)),'Fees outstanding','fees']]:
    personal?[[p.count+' / '+quota(p),'Course progress','progress'],[bookable(s,0),'Bookable lessons',go],[p.quiz==null?'—':p.quiz+'%','Quiz score',role==='learner'?'quiz':'progress'],[p.stage,'Licence',role==='learner'?'licence':'progress']]:
    isFleet?[[s.fleet.length,'Registered','fleet'],[s.fleet.length-fleet.length,'Under repair','fleet'],[rows.filter(b=>s.fleet[b.v].down).length,'Need cover','schedule'],[s.fleet.filter(v=>v.due<=plus(today,7)).length,'Due in 7 days','fleet']]:
    [[rows.length,'Open lessons','schedule'],[rows.filter(b=>ahead(b)+b.len<=0).length,'Awaiting log','schedule'],[s.bookings.filter(b=>b.done&&b.t===0&&b.day===today).length,'Completed today','schedule'],[new Set(rows.map(b=>subject(s,b))).size,'Learners today','learners']]
  return <>
    <section className="morning">
      <DrivingMap/>
      <div className="kicker"><Clock3 size={15}/>{role==='parent'?'Linked learner':isFleet?'Vehicle availability':next?'Next lesson · '+next.start+' IST':'Today'}</div>
      <h2>{focus}</h2>
      <p>{personal?p.course+' · '+p.count+' lessons used':isFleet?'Pune · Main branch':next?instructors[next.t].name+' / '+s.fleet[next.v].name+' / '+next.len+' min':'No upcoming lessons'}</p>
      <Link to={path(go)}>Open {labels[go].toLowerCase()} <ArrowRight size={16}/></Link>
    </section>
    <div className="figures">{metrics.map(([value,label,k])=><Link to={path(k)} key={label}><span>{label}</span><strong>{value}</strong></Link>)}</div>
    {personal?<Progress p={0}/>:isFleet?<Fleet/>:<div className="desk">
      <Sheet title="Today’s lessons" action={<More to={path('schedule')}>All lessons</More>}>
        <Table labels={['Time','Learner','Instructor','Vehicle']} rows={rows.map(b=>[b.start,<b>{subject(s,b)}</b>,instructors[b.t].name,s.fleet[b.v].down?'Needs cover':s.fleet[b.v].name])}/>
      </Sheet>
      {staff?<section className="sheet todo">
        <div className="line"><h2>Follow-ups</h2><More to={path('enquiries')}>All enquiries</More></div>
        {due.slice(0,5).map((l,i)=><Link key={i} to={path('enquiries')}><span className="initial">{l.name[0]}</span><span><b>{l.name}</b><small>{l.course} · {l.source}</small></span><ChevronRight size={16}/></Link>)}
        {!due.length&&<p>No follow-ups due.</p>}
      </section>:<Inbox/>}
    </div>}
  </>
}
export default function School(){
  const {section,role,user}=useDesk()
  const overview=section==='overview'
  const Screen=overview?Overview:screens[section]
  return <div className="portal">
    <div className="line schoolhead">
      <div><div className="kicker">{user} &nbsp; / &nbsp; {date(today)}</div><h1>{overview?headings[role]:labels[section]}</h1></div>
      {overview&&['office','owner'].includes(role)&&<Link className="primary" to={'/'+role+'/enquiries'}><Plus size={16}/>Enquiries</Link>}
    </div>
    <Suspense fallback={<p role="status">Loading reports…</p>}><Screen/></Suspense>
  </div>
}
