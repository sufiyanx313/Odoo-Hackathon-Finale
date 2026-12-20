import {Payment,Extras} from './Actions'
import {useRef,useState,useEffect} from 'react'
import {Link,useLocation,useNavigate} from 'react-router-dom'
import {Plus,ArrowUpRight,BookOpen,Users,CalendarDays,ChevronRight,Car,PhoneCall,ChartNoAxesCombined} from 'lucide-react'
import {useAuth} from '../portal/Access'
import {Signature} from '../portal/Intake'
import DrivingMap from '../features/DrivingMap'
import {Load,Window,Jump,Sheet,Field,Table,Empty,Export,useRead,useLive,rupees,day,clock,stamp,date,words,initials} from './common'
import {Booking,Progress,ScheduleLesson} from './Training'
import {WeekChart,SplitChart} from './Charts'

export function Office(){
  const {role}=useAuth()
  const summary=useRead('/workspace/summary')
  const follow=useRead('/enquiries?due=today')
  const agenda=useRead('/workspace/agenda')
  return <>
    <div className="morning liveHero"><DrivingMap/>
      <div className="kicker"><PhoneCall size={15}/>Today’s priorities</div>
      <Load q={follow}>{items=><h2>{items.length?items.length+' follow-up'+(items.length===1?'':'s')+' due today':'Follow-ups are clear'}</h2>}</Load>
      <Load q={agenda}>{a=><p>{a.length?'Next · '+a[0].learner_name+' · '+stamp(a[0].starts_at):'No upcoming lessons'}</p>}</Load>
      <div className="heroActions">
        <Link to={'/'+role+'/enquiries'} state={{create:true}}><Plus size={17}/>New enquiry</Link>
        <ScheduleLesson/>
        <Link to={'/'+role+'/licence'}>Pending results <ArrowUpRight size={16}/></Link>
      </div>
    </div>
    <Load q={summary}>{s=><div className="figures">{[[s.open,'Open enquiries','enquiries'],[s.active,'Active enrolments','learners'],[s.upcoming,'Upcoming today','schedule'],[rupees(s.dues),'Outstanding','fees']].map(([v,label,to])=>
      <Link key={to} to={'/'+role+'/'+to}><span>{label}<ArrowUpRight size={14}/></span><strong>{v}</strong></Link>)}</div>}</Load>
    <div className="desk">
      <section className="flow">
        <Sheet title="Follow-ups" action={<Link className="link" to={'/'+role+'/enquiries'}>All enquiries</Link>}>
          <Load q={follow}>{a=>a.length?a.slice(0,5).map(l=><Link className="jump" key={l.id} to={'/'+role+'/enquiries'} state={{focused:l.id}}><i>{initials(l.learner_name)}</i><span><b>{l.learner_name}</b><small>{l.learner_phone} · {words(l.source)}</small></span><b>{clock(l.follow_up_at)}</b><ChevronRight size={16}/></Link>):<Empty>No follow-ups due today</Empty>}</Load>
        </Sheet>
        <Sheet title="Enquiry activity"><Load q={summary}>{s=><WeekChart items={s.activity} unit="enquiries"/>}</Load></Sheet>
        <Sheet><Load q={summary}>{s=><SplitChart title="Invoice balances" currency items={[['Collected',s.collected],['Outstanding',s.dues]]}/>}</Load></Sheet>
      </section>
      <Sheet title="Shortcuts">
        {role==='owner'&&<Jump icon={ChartNoAxesCombined} to="/owner/reports" title="School performance" hint="Collections, conversion and costs"/>}
        {role==='owner'&&<Jump icon={CalendarDays} to="/owner/shift" title="Shift review" hint="Compare instructor workloads"/>}
        <Jump icon={BookOpen} to={'/'+role+'/courses'} title="Course catalogue" hint="Fees and lesson plans"/>
        <Jump icon={Users} to={'/'+role+'/learners'} title="Find a learner" hint="History, skills and bookings"/>
        <Jump icon={CalendarDays} to={'/'+role+'/schedule'} title="Schedule" hint="Manage upcoming lessons"/>
        <Jump icon={Car} to={'/'+role+'/licence'} title="Licence board" hint="Test dates and renewals"/>
      </Sheet>
    </div>
  </>
}
export function Courses(){
  const q=useRead('/courses')
  const {role}=useAuth()
  return <Load q={q}>{rows=><div className="desk courses">{rows.map(c=><Sheet key={c.id} title={c.name} action={<Car size={20}/>}>
    <div className="inside"><strong className="price">{rupees(c.price)}</strong>{!c.included&&' per session'}
      <p>{c.included?c.included+' lessons · ':''}{c.minutes} min · {words(c.vehicle_type)}</p>
      <div className="badges">{[c.theory,c.pickup&&'Pickup',c.rto_support&&'RTO support',c.simulators>0&&c.simulators+' simulator sessions'].filter(Boolean).map(s=><span key={s}>{s}</span>)}</div>
      {role!=='learner'&&<Link className="link" to={'/'+role+'/enquiries'} state={{create:true,course:c.id}}>New enquiry <ArrowUpRight size={16}/></Link>}
    </div></Sheet>)}</div>}</Load>
}
function EnquiryForm({courses,course,close,saved}){
  const {api}=useAuth()
  const [phone,set]=useState('')
  const matches=useRead(phone.length>=10?'/learners?search='+encodeURIComponent(phone):null)
  const [existing,pick]=useState('')
  return <Window title="New enquiry" wide close={close} submit="Save enquiry" disabled={!courses.length||phone.length<10||!!matches.pending} save={async f=>{
    const selected=courses.find(c=>c.id===+f.course)
    if(!selected||!existing&&!f.name?.trim())throw Error('Enter the learner’s name and course.')
    const lead=await api.post('/enquiries',{
      ...(existing?{learner_id:+existing}:{learner:{phone,full_name:f.name.trim()}}),
      source:f.source,course_id:selected.id,vehicle_type:selected.vehicle_type,notes:f.notes||null,
      follow_up_at:f.follow?f.follow+':00+05:30':null
    })
    saved(lead)
  }}>
    <div className="fields">
      <Field label="Phone" name="phone" type="tel" required pattern="[0-9]{10,15}" value={phone} onChange={e=>{set(e.target.value);pick('')}}/>
      <Field label="Learner name" name="name" required disabled={!!existing} key={existing} defaultValue={matches.data?.find(l=>l.id===+existing)?.full_name||''}/>
    </div>
    {phone.length>=10&&<Load q={matches}>{items=>items.length>0&&<Field label="Matching records" options={[{label:'Create a separate learner',value:''},...items.map(l=>({label:l.full_name+' · '+l.phone,value:l.id}))]} value={existing} onChange={e=>pick(e.target.value)}/>}</Load>}
    <div className="fields"><Field label="Course" name="course" defaultValue={course} options={courses.map(c=>({value:c.id,label:c.name}))}/>
      <Field label="Source" name="source" options={[{label:'Call',value:'call'},{label:'Walk-in',value:'walk_in'},{label:'WhatsApp',value:'whatsapp'}]}/>
    </div>
    <Field label="Follow-up · IST" type="datetime-local" name="follow" defaultValue={day(Date.now()+3600000)+'T'+clock(Date.now()+3600000)}/>
    <label>Notes<textarea name="notes" maxLength={1000}/></label>
  </Window>
}
function Invoice({bill:b}){
  return <div className="bill"><b>{b.bill_no}</b>{[['School fee','school'],['GST','tax'],['Government fee','government'],['Total','total'],['Received','paid'],['Outstanding','outstanding']].map(([label,k])=><div className="line" key={k}><span>{label}</span><b>{rupees(b[k])}</b></div>)}</div>
}
function Enrol({lead,courses,close,done}){
  const {api}=useAuth()
  const signed=useRef(null),sent=useRef({})
  const options=courses.filter(c=>c.vehicle_type===lead.vehicle_type)
  const [course,set]=useState(lead.course_id||options[0]?.id)
  const selected=options.find(c=>c.id===course)
  return <Window title={'Enrol '+lead.learner_name} wide submit="Confirm enrolment" close={close} disabled={!selected} save={async f=>{
    if(!signed.current)throw Error('Sign the enrolment form.')
    const signature=await new Promise(resolve=>signed.current.toBlob(resolve,'image/png'))
    let signed_form_id
    for(const kind of ['id_proof','address_proof','photo','signed_form']){
      const file=kind==='signed_form'?signature:f[kind]
      if(!file?.size||file.size>5242880)throw Error('Each file must be between 1 byte and 5 MB.')
      if(sent.current[kind]?.file===file)continue
      const data=new FormData()
      data.append('kind',kind);data.append('file',file,file.name||'signature.png')
      const doc=await api.post('/learners/'+lead.learner_id+'/documents',data)
      sent.current[kind]={file,id:doc.id}
      if(kind==='signed_form')signed_form_id=doc.id
    }
    done(await api.post('/enrollments',{enquiry_id:lead.id,course_id:course,signed_form_id,government_fee:f.government||'0'}))
  }}>
    <Field label="Course" value={course} onChange={e=>set(+e.target.value)} options={options.map(c=>({label:c.name,value:c.id}))}/>
    {selected?.rto_support&&<Field label="Government fee (₹)" name="government" type="number" min="0" step="0.01" defaultValue="0"/>}
    {['id_proof','address_proof','photo'].map(k=><Field key={k} label={words(k)} name={k} required type="file" accept={k==='photo'?'image/jpeg,image/png':'image/jpeg,image/png,application/pdf'}/>)}
    <Signature signed={signed}/>
  </Window>
}
export function Enquiries(){
  const {api,role}=useAuth()
  const {state,pathname}=useLocation()
  const navigate=useNavigate()
  const {notify,refresh}=useLive()
  const q=useRead('/workspace/enquiries'),cat=useRead('/courses')
  const [mode,set]=useState(state?.create?'new':'')
  const [focus,select]=useState(state?.focused)
  const [search,write]=useState('')
  const [filter,choose]=useState('Open')
  const [message,saved]=useState(null)
  const [invoice,show]=useState(null)
  const [page,turn]=useState(0)
  const lead=q.data?.find(l=>l.id===focus)
  const courses=cat.data||[]
  const close=()=>set('')
  function action(l,m){select(l.id);set(m)}
  function status(l){return l.enrollment_id?'Enrolled':l.lost_at?'Lost':l.trial?'Trial booked':'Open'}
  const rows=(q.data||[]).filter(l=>(filter==='All'||filter==='Open'&&!l.enrollment_id&&!l.lost_at||filter==='Due today'&&!l.enrollment_id&&!l.lost_at&&l.follow_up_at&&day(l.follow_up_at)===day())&&
    (l.learner_name+' '+l.learner_phone).toLowerCase().includes(search.toLowerCase())).sort((a,b)=>Number(b.id===focus)-Number(a.id===focus))
  function timeline(l){navigate('/'+role+'/learners',{state:{person:{id:l.learner_id,full_name:l.learner_name||l.learner?.full_name}}})}
  return <>
    <div className="rowControls"><input aria-label="Filter enquiries" type="search" value={search} placeholder="Name or phone" onChange={e=>{write(e.target.value);turn(0)}}/>
      <select className="field" value={filter} onChange={e=>{choose(e.target.value);turn(0)}}>{['Open','Due today','All'].map(k=><option key={k}>{k}</option>)}</select>
      <button className="primary" onClick={()=>set('new')}><Plus size={16}/>New enquiry</button></div>
    {message&&<div className="success">Enquiry saved · {message.learner.full_name}<button className="link" onClick={()=>timeline(message)}>View timeline <ArrowUpRight size={15}/></button></div>}
    {cat.error&&<Load q={cat}/>}
    <Load q={q}><Sheet title={rows.length+(rows.length===1?' enquiry':' enquiries')}><Table labels={['Learner','Course','Follow-up','Stage','Actions']} rows={rows.slice(page*12,page*12+12).map(l=>[
      <button className="name" onClick={()=>timeline(l)}>{l.learner_name}<small>{l.learner_phone}</small></button>,courses.find(c=>c.id===l.course_id)?.name||words(l.vehicle_type),stamp(l.follow_up_at),status(l),
      <div className="inlineActions">{!l.enrollment_id&&!l.lost_at?<>{!l.trial&&<button className="link" onClick={()=>action(l,'trial')}>Trial</button>}<button className="link" onClick={()=>action(l,'enrol')}>Enrol</button><button onClick={()=>action(l,'lost')}>Mark lost</button></>:<button className="link" onClick={()=>timeline(l)}>Timeline</button>}</div>
    ])}/>{rows.length>12&&<div className="pager"><button disabled={!page} onClick={()=>turn(page-1)}>Previous</button>{page+1} / {Math.ceil(rows.length/12)}<button disabled={(page+1)*12>=rows.length} onClick={()=>turn(page+1)}>Next</button></div>}</Sheet></Load>
    {mode==='new'&&courses.length>0&&<EnquiryForm courses={courses} course={state?.course} close={close} saved={l=>{saved(l);turn(0);choose('Open');write('');select(l.id);refresh()}}/>}
    {lead&&mode==='trial'&&<Booking enquiry={lead} close={close}/>}
    {lead&&mode==='lost'&&<Window title="Close enquiry" close={close} submit="Mark lost" save={async()=>{await api.patch('/enquiries/'+lead.id+'/lost');turn(0);refresh();notify('Enquiry closed')}}>Mark {lead.learner_name} as lost?</Window>}
    {lead&&mode==='enrol'&&<Enrol lead={lead} courses={courses} close={close} done={({bill})=>{show(bill);turn(0);refresh();notify('Enrolment saved')}}/>}
    {invoice&&<Window title="Course invoice" close={()=>show(null)}><Invoice bill={invoice}/></Window>}
  </>
}
function History({person}){
  const q=useRead('/learners/'+person.id+'/timeline')
  return <Load q={q}>{a=>a.length?<div className="historyList">{a.map((r,i)=><div className="item" key={i}><small>{stamp(r.occurred_at)}</small>
    <b>{words(r.type)} · #{r.id}</b><p>{Object.entries(r.details||{}).filter(([,v])=>v!=null).map(([k,v])=>words(k)+' '+(k.endsWith('_at')?stamp(v):['total','paid','outstanding'].includes(k)?rupees(v):String(v))).join(' · ')}</p>
  </div>)}</div>:<Empty>No events for this learner</Empty>}</Load>
}
export function Learners(){
  const {state}=useLocation()
  const [search,set]=useState(state?.search||state?.person?.full_name||'')
  const [term,find]=useState(search)
  const [person,select]=useState(state?.person)
  const [view,tab]=useState('Timeline')
  useEffect(()=>{const timer=setTimeout(()=>find(search.trim()),250);return()=>clearTimeout(timer)},[search])
  const q=useRead(term?'/learners?search='+encodeURIComponent(term):null)
  return <div className="peopleGrid"><Sheet title="Learner directory"><div className="inside"><input type="search" aria-label="Find learner" placeholder="Name or phone" value={search} onChange={e=>{set(e.target.value);select(null)}}/></div>
    {term&&<Load q={q}>{items=>items.length?items.map(l=><button key={l.id} className="jump" aria-pressed={person?.id===l.id} onClick={()=>{select(l);tab('Timeline')}}><i>{initials(l.full_name)}</i><span>{l.full_name}<small>{l.phone}</small></span><ChevronRight size={16}/></button>):<Empty>No matching learners</Empty>}</Load>}
  </Sheet>
  {person?<Sheet title={person.full_name}><div className="inside"><div className="seg">{['Timeline','Progress'].map(k=><button aria-pressed={view===k} key={k} onClick={()=>tab(k)}>{k}</button>)}</div></div>
    {view==='Timeline'?<History person={person}/>:<Progress id={person.id}/>}</Sheet>:<Sheet><Empty>Search by name and select a learner to view their history.</Empty></Sheet>}</div>
}
export function Bills(){
  const {role}=useAuth()
  const q=useRead('/workspace/bills')
  const [bill,show]=useState(null)
  const [search,set]=useState('')
  const rows=(q.data||[]).filter(b=>(b.full_name+' '+b.bill_no).toLowerCase().includes(search.toLowerCase()))
  const labels=['Bill','Learner','Course','Due date','Total','Outstanding']
  return <>{role!=='learner'&&<Extras/>}<Load q={q}><Sheet title="Invoices" action={<Export name="invoices" rows={[labels,...rows.map(b=>[b.bill_no,b.full_name,b.course,b.due_on,b.total,b.outstanding])]}/>}>
    <div className="inside"><input type="search" aria-label="Search invoices" placeholder="Search name or bill number" value={search} onChange={e=>set(e.target.value)}/></div>
    <Table labels={labels} rows={rows.map(b=>[<button className="link" onClick={()=>show(b)}>{b.bill_no}</button>,b.full_name,b.course,date(b.due_on),rupees(b.total),rupees(b.outstanding)])}/>
    {bill&&<Payment bill={bill} close={()=>show(null)}/>}
  </Sheet></Load></>
}
