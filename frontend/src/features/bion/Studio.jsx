import {useAuth} from '../../portal/Access'
import {useEffect,useState,useRef} from 'react'
import {NavLink, Link, useParams, useNavigate, Navigate} from 'react-router-dom'
import {ArrowUpRight,RotateCcw,CalendarClock,TrendingUp,Car,UserRoundPlus,ReceiptText,GraduationCap,Tag,UsersRound,ChevronRight} from 'lucide-react'
import Scanning from './Scanning'
import {Brief,Evidence} from './Brief'
import './studio.css'

const fee=['fee','Course fee (₹)',7500,1]
const models={
  capacity:['Unused capacity',CalendarClock,'Fill afternoon slots','How many complete courses fit into open lesson slots?',[
    ['slots','Free slots in the batch',240],['lessons','Lessons per course',20,1],['demand','Interested learners',12],fee],
    'Full courses = free slots ÷ lessons per course, rounded down. Multiply the smaller of available places and interested learners by the fee. Slots must be compatible.'],
  conversion:['Enquiry conversion',TrendingUp,'Turn follow-ups into enrolments','Compare monthly intake against a target conversion rate.',[
    ['leads','Monthly enquiries',200],['rate','Current conversion (%)',60,0,100],['target','Target conversion (%)',70,0,100],['places','Spare course places',20],fee],
    'Multiply enquiries by each rate and round down to whole learners. Extra enrolments cannot exceed spare places.'],
  leakage:['Revenue leakage',ReceiptText,'Recover missed charges','Estimate collections from separate billed and unbilled amounts.',[
    ['unbilled','Unbilled extra lessons',12],['charge','Fee per extra (₹)',450],['dues','Unpaid invoices (₹)',0],['recovery','Collection assumption (%)',100,0,100]],
    'Multiply unbilled lessons by their fee, add outstanding invoices and apply the collection percentage. Exclude extras already invoiced.'],
  fleet:['Fleet costs',Car,'Review Car 07','Compare vehicles at the same monthly teaching hours.',[
    ['fuel','Current fuel (₹)',18000],['repair','Current repairs (₹)',12000],['newFuel','New fuel (₹)',14000],['newRepair','New repairs (₹)',4000],['finance','New financing (₹)',0],['hours','Teaching hours',150,1]],
    'Current fuel and repairs versus proposed fuel, repairs and monthly financing. Purchase price, resale value and downtime are excluded.'],
  hiring:['Instructor hiring',UserRoundPlus,'Add a morning instructor','Estimate monthly contribution after new staffing costs.',[
    ['demand','Waiting learners',8],['places','Extra places available',8],fee,['pay','Monthly pay (₹)',25000],['other','Other monthly costs (₹)',10000]],
    'Additional enrolments are limited by both demand and extra course capacity. Subtract pay and other incremental costs from course billings.'],
  skills:['Skill progress',GraduationCap,'Plan the remaining lessons','Allocate practice time using instructor scores out of five.',[
    ['remaining','Lessons remaining',3,0,100],['parking','Reverse parking',2,1,5],['hill','Hill start',3,1,5],['steering','Steering',5,1,5],['goal','Target score',4,1,5]],
    'Divide whole lessons in proportion to the gap between each skill and the target. Scores stay unchanged until reassessment.'],
  pricing:['Course pricing',Tag,'Test a new course price','Enter expected demand at the proposed price.',[
    fee,['count','Current enrolments',100],['proposed','New price (₹)',7000,1],['expected','Expected enrolments',115],['capacity','Available places',120]],
    'Compare current fee × enrolments with new price × expected enrolments capped by available places. This estimates gross billings before costs.'],
  workload:['Workload',UsersRound,'Balance the morning shift','06:00–12:00 IST · 45-minute car lessons from 06:00',[
    ['a','Aarav · lessons',7,0,8],['b','Kabir · lessons',3,0,8],['first','Aarav · ₹ / hour',240],['second','Kabir · ₹ / hour',200]],
    'The engine tests single transfers from 85% load, requires at least 15 points of relief and rejects conflicts. Comparable costs break ties.']
}
const format=n=>(n<0?'−':'')+'₹'+Math.abs(n).toLocaleString('en-IN',{maximumFractionDigits:2})
const defaults=fields=>Object.fromEntries(fields.map(([k,,n])=>[k,n]))
const names=['Aarav','Kabir']
function Workload({data,people:names,live}){
  const [index,choose]=useState(0)
  const move=data.candidates[index]
  return <>
    <div className="outcome">
      <div className="kicker">Workload gap</div>
      <h2>{move?move.before.gapPp+' → '+move.after.gapPp+' pts':'No eligible move'}</h2>
      <p>{move?'Move the '+move.start.slice(11,16)+' lesson from '+names[move.fromId-1]+' to '+names[move.toId-1]+'.':data.rows.some(r=>r.overloaded)?data.blocked.find(b=>b.code==='LOW_RELIEF'||b.code==='NEW_OVERLOAD')?.reason??data.message:data.message}</p>
    </div>
    <div className="readout">
      {move&&<label>Lesson<select className="field" value={index} onChange={e=>choose(+e.target.value)}>{data.candidates.map((m,i)=><option value={i} key={m.slotId}>{m.start.slice(11,16)} – {m.end.slice(11,16)} · {live?'Scenario car ':'Car 0'}{m.vehicleId}</option>)}</select></label>}
      {data.rows.map((r,i)=><div key={i}><span>{names[i]} · load</span><b>{r.bookedPercent}% {move?'→ '+move.after.load[r.instructorId===move.fromId?0:1]+'%':''}</b></div>)}
      {move&&<div><span>Estimated teaching cost</span><b>{format(move.before.costPaise/100)} → {format(move.after.costPaise/100)}</b></div>}
      {!live&&<Link className="link" to="/owner/bion">Review the original shift <ArrowUpRight size={16}/></Link>}
    </div>
  </>
}
function Impact({data}){
  const {current,proposed,label,rows,advice,unit}=data
  const display=unit==='₹'?format:n=>n+' lessons'
  const diff=proposed-current
  return <>
    <div className="outcome">
      <div className="kicker">{label}</div>
      <h2>{diff>0?'+':''}{display(diff)}</h2>
      <p>{advice}</p>
    </div>
    <div className="readout">
      {[current,proposed].map((n,i)=><section key={i} className="impactbar">
        <span>{i?'Scenario':'Baseline'}</span><i><em style={{width:100*Math.abs(n)/Math.max(1,Math.abs(current),Math.abs(proposed))+'%',background:n<0?'#bd6549':i?'#138566':'#97aaa3'}}/></i><b>{display(n)}</b>
      </section>)}
      {rows.map(([k,v])=><div key={k}><span>{k}</span><b>{v}</b></div>)}
    </div>
  </>
}

export default function Studio({drafts,update,school,live}){
  const {model}=useParams()
  if(!Object.hasOwn(models,model))return <Navigate to="/owner/scale/capacity" replace/>
  return <>
    <div className="title studioTitle"><h1>Scale with <strong>BION</strong></h1>{live?<button className="link" disabled={live.pending} onClick={live.retry}><RotateCcw size={15}/>Refresh data</button>:<Link className="link" to="/owner/bion">Shift decisions <ArrowUpRight size={16}/></Link>}</div>
    <div className="studio">
      <aside>
        <div className="kicker">Scenarios</div>
        {Object.entries(models).map(([key,[name,Icon]])=><NavLink key={key} to={'/owner/scale/'+key}><Icon size={18}/>{name}<ChevronRight size={15}/></NavLink>)}
      </aside>
      {live&&!live.data&&!live.error?<div className="skeleton" role="status" aria-label="Loading school data"><i/><i/><i/></div>:
        <Calculator key={model+JSON.stringify(live?.data?.[model])} model={model} school={school} live={live} draft={drafts[model]} set={values=>update({...drafts,[model]:values})}/>}

    </div>
  </>
}
function Calculator({model,draft,set,school,live}){
  const {api}=useAuth()
  const navigate=useNavigate()
  const dues=school?.people.reduce((sum,p)=>sum+p.due,0)
  const [name,Icon,originalTitle,sub,originalFields,formula]=models[model]
  const suggestion=live?.data?.[model]
  const lbl=suggestion?.labels||{}
  const title=live&&model==='fleet'?'Review vehicle costs':live&&model==='capacity'?'Find spare course places':originalTitle
  const people=live?[lbl.a||'Instructor A',lbl.b||'Instructor B']:names
  const fields=originalFields.map(([k,label,...spec])=>[k,model==='workload'?label.replace('Aarav',people[0]).replace('Kabir',people[1]):lbl[k]||label,...spec])
  const initial=live?Object.fromEntries(fields.map(([k])=>[k,suggestion?.values[k]??''])):defaults(fields)
  const [manual,toggle]=useState(!live||!suggestion)
  const values=manual?(draft||initial):initial
  const [result,save]=useState(null)
  const [submitted,submit]=useState(null)
  const panel=useRef(null)
  const running=submitted!==null&&!result
  function edit(next){
    submit(null)
    save(null)
    set(next)
  }
  function analyse(){
    if(invalid||running)return
    save(null)
    submit({body})
    if(window.matchMedia('(max-width:680px)').matches)panel.current.scrollIntoView({block:'nearest'})
  }
  const invalid=fields.find(([k,,,min=0,max=1000000])=>values[k]===''||!Number.isSafeInteger(+values[k])||+values[k]<min||+values[k]>max)
  const body=JSON.stringify({key:model,counts:manual?undefined:suggestion?.counts,thirdSkill:lbl.hill,values:Object.fromEntries(fields.map(([k])=>[k,+values[k]]))})
  useEffect(()=>{
    if(!submitted)return
    const controller=new AbortController()
    const started=performance.now()
    let reveal
    async function calculate(){
      try{
        let data
        if(live)data=await api.post('/workspace/simulate',JSON.parse(submitted.body),{signal:controller.signal})
        else {
          const response=await fetch('/__studio',{method:'POST',body:submitted.body,signal:controller.signal,headers:{'Content-Type':'application/json'}})
          if(!response.ok)throw Error()
          data=await response.json()
        }
        if(controller.signal.aborted)return
        const remaining=Math.max(0,2000-(performance.now()-started))
        reveal=setTimeout(()=>save({data}),remaining)
      }catch{if(!controller.signal.aborted)save({error:true})}
    }
    calculate()
    return ()=>{clearTimeout(reveal);controller.abort()}
  },[submitted])
  return <>
    <section className="calc">
      <div className="line">
        <div className="kicker"><Icon size={16}/>{name}</div>
        <label className="mobileModel">
          <Icon size={17}/>
          <select aria-label="Scenario" value={model} onChange={e=>navigate('/owner/scale/'+e.target.value)}>
            {Object.entries(models).map(([id,[label]])=><option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        {manual&&<button className="link" onClick={()=>edit(initial)}><RotateCcw size={15}/>Reset</button>}
      </div>
      <h2>{title}</h2>
      {live?<><div className="seg scenarioMode">{['Suggested','Manual simulation'].map((v,i)=><button key={v} aria-pressed={manual===!!i} disabled={!i&&!suggestion} onClick={()=>{submit(null);save(null);toggle(!!i)}}>{v}</button>)}</div>
        <p>{manual?sub:suggestion?.basis}</p>
        {!manual&&<Evidence context={live.data.context} model={model} values={values} labels={lbl}/>}
        {live.error&&<p role="alert">{live.error}</p>}</>:<p>{sub}</p>}
      <details key={String(manual)} className="modelInputs" open={manual}>
      <summary>{manual?'Simulation inputs':'View figures and assumptions'}</summary>
      <div className="inputs">{fields.map(([key,label,,min=0,max=1000000])=><label key={key}>{label}
        <input type="number" inputMode="numeric" required readOnly={!manual} placeholder="—" value={values[key]} min={min} max={max} onChange={e=>edit({...values,[key]:e.target.value})}/>
      </label>)}</div></details>
      {!live&&model==='leakage'&&<button className="link" onClick={()=>edit({...values,dues})}>Use school balance · {format(dues)}</button>}
      <button className="primary analyse" onClick={analyse} disabled={!!invalid||running}>
        {running?'Analysing…':'Analyse'}{!running&&<ChevronRight size={17}/>}
      </button>
      <details className="math"><summary>How it works</summary><p>{formula}</p></details>
    </section>
    <section ref={panel} aria-live="polite" className="impact">
      {invalid&&!manual?<div className="awaiting"><Icon size={30}/><b>More records needed</b>
        <p>{fields.filter(([k])=>values[k]==='').map(([,label])=>label).join(' · ')||invalid[1]}</p>
        <button className="link" onClick={()=>toggle(true)}>Enter manually</button></div>:invalid?<p role="alert">{invalid[1]} needs a whole number from {invalid[3]??0} to {invalid[4]??1000000}.</p>:
        running?<Scanning model={model}/>:!result?<div className="awaiting"><Icon size={35} strokeWidth={1.4}/>{manual?'Scenario preview':'What could improve?'}{!manual&&<p>{model==='workload'?'Can one transfer reduce the load gap?':models[model][3]}</p>}</div>:
        result.error?<p role="alert">Calculation failed. Select Analyse to retry.</p>:
        <>{!manual&&<Brief model={model} suggestion={suggestion} context={live.data.context} data={result.data}/>}
        {model==='workload'?<Workload live={live} people={people} key={body} data={result.data}/>:<Impact data={result.data}/>}</>}
    </section>
  </>
}
