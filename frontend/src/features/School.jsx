import {useState} from 'react'
import {Link,NavLink,useParams,Navigate} from 'react-router-dom'
import {ArrowUpRight,ArrowRight,Plus,ChevronRight,Download,Clock3,CalendarDays,X,Milestone,CarFront,ClipboardList,PhoneCall} from 'lucide-react'

const courses={'Car Learner':7500,'Two-Wheeler':3500,'Car + Licence':10500,'Refresher':700}
const money=n=>'₹'+n.toLocaleString('en-IN')
const sections={overview:'Overview',enquiries:'Enquiries',schedule:'Schedule',learners:'Learners',fleet:'Fleet',fees:'Fees'}
const day='09 Jan 2030'
const seed={
  leads:[['Neel Patil','Car Learner','Call'],['Sara Ali','Two-Wheeler','Walk-in'],['Rohan Shah','Car + Licence','WhatsApp']].map(([name,course,source])=>({name,course,source,status:'Follow up',due:'2030-01-09'})),
  people:[['Priya Joshi','Car + Licence',12,5250,'RTO · 16 Jan',2],['Yash Mehta','Car Learner',7,0,'LL issued',4],['Meera Rao','Two-Wheeler',6,1750,'LL test · 14 Jan',3],['Arjun Shah','Car Learner',15,3750,'LL issued',4],['Sana Khan','Car + Licence',18,0,'RTO · 20 Jan',5],['Kunal Patil','Two-Wheeler',3,0,'Documents',2]].map(([name,course,count,due,stage,skill])=>({name,course,count,due,stage,skill})),
  fleet:[['Car 03','Service · 12 Jan',9300],['Car 08','Insurance · 26 Jan',11400],['Scooter 02','PUC · 18 Jan',2400],['Car 05','Service · 28 Jan',6200],['Scooter 04','Service · 23 Jan',1500]].map(([name,due,cost])=>({name,due,cost,down:false})),
  bookings:[['07:00',0,0,0],['07:00',1,1,1],['07:45',2,2,2],['08:15',3,0,0],['09:00',4,1,1],['09:30',5,2,2]].map(([time,person,teacher,vehicle])=>({time,person,teacher,vehicle,done:false}))
}
const teachers=['Aarav Shah','Kabir Mehta','Nisha Rao']
const quota=p=>({'Two-Wheeler':10,Refresher:1}[p.course]??20)
const duration=p=>({'Two-Wheeler':30,Refresher:60}[p.course]??45)
const minutes=t=>+t.slice(0,2)*60 + +t.slice(3)
const vehicleType=p=>p.course==='Two-Wheeler'?'Scooter':'Car'
const csvValue=v=>'"'+String(v).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"'
export function useSchool(){return useState(seed)}

function DrivingMap(){
  return <svg aria-hidden="true" viewBox="0 0 490 240" className="mapArt">
    <defs>
      <pattern id="streets" width="106" height="86" patternUnits="userSpaceOnUse" patternTransform="rotate(-27)">
        <rect width="102" height="82" rx="10" fill="#ffffff06" stroke="#85c2a445"/>
        <path d="M42 0V82M0 28H102M68 28V82M0 54H42" stroke="#85c2a432" fill="none"/>
      </pattern>
      <linearGradient id="shade"><stop stopColor="white" stopOpacity="0"/><stop offset=".4" stopColor="white"/></linearGradient>
      <mask id="roadmask"><rect width="490" height="240" fill="url(#shade)"/></mask>
    </defs>
    <g mask="url(#roadmask)">
      <rect width="490" height="240" fill="url(#streets)"/>
      <path d="M-20 200Q150 40 240 115T530 90" stroke="#28615b" strokeWidth="31" fill="none"/>
      <path d="M-10 260L192 157Q211 147 201 127L183 91Q176 77 193 68L355 -14" stroke="#a1ead422" strokeWidth="12" fill="none"/>
      <path id="coursepath" d="M113 197L191 157Q211 147 201 127L183 91Q176 77 193 68L259 35Q274 28 282 43L324 126Q332 142 348 134L418 98" stroke="#94f9c3" strokeWidth="4" fill="none"/>
      <use href="#coursepath" strokeDasharray="3 23" strokeLinecap="round" className="drive"/>
      <circle cx="113" cy="197" r="8" fill="#123932" stroke="#a3f8c9" strokeWidth="4"/>
      <circle cx="418" cy="98" r="25" fill="#a3ffca33"/>
      <path d="M418 98Q384 63 418 57Q452 63 418 98" fill="#acfac9"/><circle cx="418" cy="73" r="7" fill="#173f35"/>
      <g transform="translate(307 93) rotate(-27)">
        <rect x="-14" y="-28" width="34" height="63" rx="10" fill="#10201f" opacity=".65"/>
        <rect x="-15" y="-31" width="30" height="61" rx="10" fill="#e6f0e9" stroke="#20483d" strokeWidth="2"/>
        <path d="M-12 -17Q0 -22 12 -17V17Q0 22 -12 17Z" fill="#224743"/>
        <rect x="-10" y="-10" width="20" height="22" rx="4" fill="#fafdfa"/>
        <path d="M-11 25h7M4 25h7" stroke="#e88156" strokeWidth="3"/>
      </g>
    </g>
  </svg>
}

function Editor({title,children,save,close}){
  const [error,setError]=useState('')
  return <dialog ref={d=>{if(d&&!d.open)d.showModal()}} onCancel={close}>
    <form onSubmit={e=>{e.preventDefault();const msg=save(Object.fromEntries(new FormData(e.currentTarget)));if(msg)setError(msg);else close()}}>
      <div className="line"><h2>{title}</h2><button type="button" aria-label="Close" onClick={close}><X size={20}/></button></div>
      {children}
      {error&&<p role="alert">{error}</p>}
      <button className="primary">Save</button>
    </form>
  </dialog>
}
function Select({name,caption,options,value}){
  return <label>{caption}<select className="field" required name={name} defaultValue={value}>{options.map((s,i)=><option key={i} value={i}>{s}</option>)}</select></label>
}
function Table({labels,children}){
  return <div className="scroll"><table><thead><tr>{labels.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
}
export default function School({school,setSchool}){
  const {section='overview'}=useParams()
  const [edit,open]=useState(null)
  const [search,filter]=useState('')
  if(!Object.hasOwn(sections,section))return <Navigate replace to="/"/>
  const {leads,people,fleet,bookings}=school
  const update=changes=>setSchool({...school,...changes})
  const patch=(list,i,obj)=>list.map((v,j)=>j===i?{...v,...obj}:v)
  const schedule=bookings.map((v,i)=>({...v,i})).sort((a,b)=>a.time.localeCompare(b.time))
  const follow=leads.filter(l=>l.status==='Follow up'&&l.due<='2030-01-09')
  const due=people.reduce((s,p)=>s+p.due,0)
  const total=people.reduce((s,p)=>s+courses[p.course],0)
  const left=bookings.filter(b=>!b.done)
  const next=left.length?schedule.find(b=>!b.done):null
  const overview=section==='overview'
  function conflict(time,p,t,v){
    const start=minutes(time), end=start+duration(people[p])
    if(start<360||end>1200)return 'Choose a time between 06:00 and 20:00.'
    if(fleet[v].down||!fleet[v].name.startsWith(vehicleType(people[p])))return 'Select an available '+vehicleType(people[p]).toLowerCase()+'.'
    if(people[p].count+left.filter(l=>l.person===p).length>=quota(people[p]))return 'No course lessons remaining.'
    if(bookings.some(l=>(l.teacher===t||l.vehicle===v||l.person===p)&&start<minutes(l.time)+duration(people[l.person])&&minutes(l.time)<end))return 'The instructor, vehicle or learner is already booked.'
  }
  function enroll(l,i){
    if(people.some(p=>p.name.toLowerCase()===l.name.toLowerCase()))return
    update({leads:patch(leads,i,{status:'Enrolled'}),people:[...people,{name:l.name,course:l.course,count:0,due:courses[l.course],stage:'Documents',skill:0}]})
  }
  function complete(l){
    update({bookings:patch(bookings,l.i,{done:true}),people:patch(people,l.person,{count:people[l.person].count+1})})
  }
  const current=edit?.i
  const edited=people[current]
  const csv=[['Learner','Course','Billed INR','Received INR','Due INR'],...people.map(p=>[p.name,p.course,courses[p.course],courses[p.course]-p.due,p.due])].map(row=>row.map(csvValue).join(',')).join('\n')
  const previewRows=schedule.filter(l=>!l.done).slice(0,4)
  return <div className="school">
    <div className="schoolnav">{Object.entries(sections).map(([id,label])=><NavLink end key={id} to={id==='overview'?'/':'/school/'+id}>{label}</NavLink>)}</div>
    <div className="line schoolhead">
      <div><div className="kicker">Pune &nbsp; / &nbsp; Wednesday, {day}</div><h1>{overview?'School overview':sections[section]}</h1></div>
      {['overview','enquiries','schedule'].includes(section)&&<button className="primary" onClick={()=>open({type:section==='schedule'?'book':'lead'})}><Plus size={17}/>{section==='schedule'?'Book lesson':'New enquiry'}</button>}
      {section==='fees'&&<a className="secondary" href={'data:text/csv;charset=utf-8,'+encodeURIComponent(csv)} download="FirstGear-fees.csv"><Download size={16}/>Export CSV</a>}
      {section==='learners'&&<input aria-label="Search learners" placeholder="Search by name" type="search" value={search} onChange={e=>filter(e.target.value)}/>}
    </div>
    {overview&&<>
      <div className="morning">
        <DrivingMap/>
        <div className="kicker"><Clock3 size={15}/>{next?'Next lesson · '+next.time+' IST':'All lessons complete'}</div>
        <h2>{next?people[next.person].name:'Schedule clear'}</h2>
        {next&&<p>{teachers[next.teacher]} &nbsp; / &nbsp; {fleet[next.vehicle].name} &nbsp; / &nbsp; {duration(people[next.person])} min</p>}
        <Link to="/school/schedule">Open schedule <ArrowRight size={16}/></Link>
      </div>
      <div className="figures">
        {[[CalendarDays,bookings.length,'Lessons today','schedule'],[PhoneCall,follow.length,'Follow-ups due','enquiries'],[CarFront,fleet.filter(v=>!v.down).length,'Vehicles in service','fleet'],[ClipboardList,money(due),'Fees outstanding','fees']].map(([Icon,value,label,route])=>
          <Link key={label} to={'/school/'+route}><span><Icon size={16}/>{label}</span><strong>{value}</strong></Link>)}
      </div>
    </>}
    <div className={overview?'desk':''}>
      {(overview||section==='schedule')&&<section className="sheet">
        {overview&&<div className="line"><h2>Upcoming lessons</h2><Link className="link" to="/school/schedule">All lessons <ArrowUpRight size={15}/></Link></div>}
        <Table labels={['Time','Learner','Instructor','Vehicle',...(overview?[]:['Status'])]}>
          {(overview?previewRows:schedule).map(l=><tr key={l.i}><td>{l.time}</td><td><b>{people[l.person].name}</b></td><td>{teachers[l.teacher]}</td><td>{fleet[l.vehicle].name}</td>{!overview&&<td>{l.done?'Completed':fleet[l.vehicle].down?'Needs cover':<button className="link" onClick={()=>complete(l)}>Complete</button>}</td>}</tr>)}
        </Table>
        {overview&&!next&&<p>All lessons complete.</p>}
      </section>}
      {overview&&<section className="sheet todo">
        <div className="line"><h2>Follow-ups</h2><Link className="link" to="/school/enquiries">All enquiries <ArrowUpRight size={15}/></Link></div>
        {follow.slice(0,4).map(l=><Link key={l.name} to="/school/enquiries"><span className="initial">{l.name[0]}</span><span><b>{l.name}</b><small>{l.course} · {l.source}</small></span><ChevronRight size={16}/></Link>)}
        {!follow.length&&<p>No calls due today.</p>}
      </section>}
      {section==='enquiries'&&<section className="sheet"><Table labels={['Name','Course','Source','Follow-up','Stage','Action']}>
        {leads.map((l,i)=><tr key={i}><td><b>{l.name}</b></td><td>{l.course}</td><td>{l.source}</td><td>{l.due}</td><td>{l.status}</td><td>{l.status!=='Enrolled'&&<button className="link" onClick={()=>l.status==='Follow up'?update({leads:patch(leads,i,{status:'Contacted'})}):enroll(l,i)}>{l.status==='Follow up'?'Mark contacted':'Enrol'}</button>}</td></tr>)}
      </Table></section>}
      {section==='learners'&&<section className="sheet"><Table labels={['Learner','Course','Progress','Licence','Hill start','']}>
        {people.map((p,i)=>p.name.toLowerCase().includes(search.trim().toLowerCase())&&<tr key={i}><td><b>{p.name}</b></td><td>{p.course}</td><td>{p.count} / {quota(p)}</td><td>{p.stage}</td><td>{p.skill?p.skill+' / 5':'—'}</td><td><button className="link" onClick={()=>open({type:'progress',i})}>Update</button></td></tr>)}
      </Table>{!people.some(p=>p.name.toLowerCase().includes(search.trim().toLowerCase()))&&<p>No matching learner.</p>}</section>}
      {section==='fleet'&&<section className="sheet"><Table labels={['Vehicle','Next deadline','Monthly cost','Status','Action']}>
        {fleet.map((v,i)=><tr key={i}><td><b>{v.name}</b></td><td>{v.due}</td><td>{money(v.cost)}</td><td>{v.down?'Under repair':'Available'}</td><td><button className="link" onClick={()=>open({type:'fleet',i})}>{v.down?'Return to service':'Report breakdown'}</button></td></tr>)}
      </Table></section>}
      {section==='fees'&&<section className="sheet">
        <div className="line feehead"><h2>Collected {money(total-due)}</h2><b>Due {money(due)}</b><Link className="link" to="/owner/scale/leakage">Review collections <ArrowUpRight size={15}/></Link></div>
        <Table labels={['Learner','Billed','Received','Balance','Action']}>
        {people.map((p,i)=><tr key={i}><td>{p.name}</td><td>{money(courses[p.course])}</td><td>{money(courses[p.course]-p.due)}</td><td>{money(p.due)}</td><td>{p.due?<button className="link" onClick={()=>open({type:'pay',i})}>Record payment</button>:'Settled'}</td></tr>)}
      </Table></section>}
    </div>
    {edit&&<Editor title={{lead:'New enquiry',book:'Book lesson',pay:'Record payment',progress:'Update learner',fleet:fleet[current]?.name}[edit.type]} close={()=>open(null)} save={f=>{
      if(edit.type==='lead'){
        if(!f.name.trim()||[...people,...leads].some(p=>p.name.toLowerCase()===f.name.trim().toLowerCase()))return 'Enter a new learner name.'
        update({leads:[{name:f.name.trim(),course:Object.keys(courses)[f.course],source:['Call','Walk-in','WhatsApp'][f.source],status:'Follow up',due:f.due},...leads]})
      }
      if(edit.type==='book'){
        const issue=conflict(f.time,+f.person,+f.teacher,+f.vehicle)
        if(issue)return issue
        update({bookings:[...bookings,{time:f.time,person:+f.person,teacher:+f.teacher,vehicle:+f.vehicle,done:false}]})
      }
      if(edit.type==='pay')update({people:patch(people,current,{due:edited.due-Number(f.pay)})})
      if(edit.type==='progress')update({people:patch(people,current,{skill:+f.skill,stage:f.stage.trim()||edited.stage})})
      if(edit.type==='fleet'){
        const v=fleet[current]
        const changed=bookings.map(l=>({...l}))
        if(!v.down)for(const l of changed.filter(l=>!l.done&&l.vehicle===current)){
          const alt=fleet.findIndex((car,i)=>i!==current&&!car.down&&car.name.startsWith(vehicleType(people[l.person]))&&!changed.some(b=>b.vehicle===i&&minutes(l.time)<minutes(b.time)+duration(people[b.person])&&minutes(b.time)<minutes(l.time)+duration(people[l.person])))
          if(alt>=0)l.vehicle=alt
        }
        update({fleet:patch(fleet,current,{down:!v.down}),bookings:changed})
      }
    }}>
      {edit.type==='lead'&&<><label>Learner name<input name="name" required maxLength="50"/></label><Select name="course" caption="Course" options={Object.keys(courses)}/><Select name="source" caption="Source" options={['Call','Walk-in','WhatsApp']}/><label>Follow-up date<input name="due" type="date" defaultValue="2030-01-09" required/></label></>}
      {edit.type==='book'&&<><Select name="person" caption="Learner" options={people.map(p=>p.name)}/><Select name="teacher" caption="Instructor" options={teachers}/><Select name="vehicle" caption="Vehicle" options={fleet.map(v=>v.name)}/><label>Start time · {day}<input type="time" name="time" required defaultValue="10:30"/></label></>}
      {edit.type==='pay'&&<label>{edited.name} · Due {money(edited.due)}<input type="number" name="pay" min="1" max={edited.due} required defaultValue={edited.due}/></label>}
      {edit.type==='progress'&&<><label>Licence stage<input name="stage" defaultValue={edited.stage} required maxLength="40"/></label><label>Hill start · out of 5<input type="number" name="skill" min="1" max="5" defaultValue={edited.skill||1} required/></label></>}
      {edit.type==='fleet'&&<p>{fleet[current].down?'Return this vehicle to service?':'Mark unavailable and move bookings to compatible free vehicles. Unmatched bookings will show as needing cover.'}</p>}
    </Editor>}
  </div>
}
