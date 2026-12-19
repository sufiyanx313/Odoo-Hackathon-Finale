import {useState, useRef} from 'react'
import {Link} from 'react-router-dom'
import {CalendarDays, ArrowRight, Clock3, CarFront, ArrowUpRight, ChevronDown, Check, Info, Route, Sun, SlidersHorizontal, CircleCheck, Layers3} from 'lucide-react'
import LoadChart from './LoadChart'

const names = ['Aarav Shah','Kabir Mehta']
const initials = ['AS','KM']
const time = iso => iso.slice(11,16)
const percent = n => n==null?'N/A':Number(n.toFixed(1))+'%'
const price = n => n==null?'Unknown':'₹'+(n/100).toLocaleString('en-IN')

export default function Bion({state,notice,decide,applied}) {
  const {instructors,candidates,blocked,lessons,exceptions} = state
  const [choice,setChoice] = useState(0)
  const [preview,setPreview] = useState(false)
  const [action,setAction] = useState('')
  const [reason,setReason] = useState('')
  const dialog = useRef()
  const move = candidates[choice]
  const view = preview ? move.after : move?.before
  const loads = view?.load ?? instructors.map(p=>p.bookedPercent)
  const busy = loads.some(l=>l>=state.threshold)
  function ask(value) {
    setAction(value)
    setReason('')
    dialog.current.showModal()
  }
  function select(i) {
    setChoice(i)
    setPreview(false)
  }
  return <>
    <div className="title">
      <h1>Shift intelligence</h1>
      <div className="date"><CalendarDays size={16}/> Thu, 10 Jan 2030 <i/> <Sun size={17}/> Morning shift</div>
    </div>
    {notice && <div role="status" className="notice">{notice.text}
      {notice.id && <Link className="link" to={'/owner/audit?decision='+notice.id}>View audit trail <ArrowUpRight size={15}/></Link>}
    </div>}
    <div className="dashboard">
      <section className="hero">
        <div className="heroTop"><h2>Instructor workload</h2><span className="status"><i/>{preview?'Preview':busy?'High load':'Balanced'}</span></div>
        <div className="visual">
          <div className="people">
            {instructors.map((p,i)=><div className="person" key={p.instructorId}>
              <div><i/>{names[i]}</div>
              <strong>{percent(loads[i])}</strong>
              <small>{view?.minutes[i]??p.minutes} / {p.capacity} min</small>
            </div>)}
          </div>
          <LoadChart loads={loads}/>
        </div>
        <div className="heroBottom">
          <span><Clock3 size={15}/> 06:00 – 12:00 IST</span>
          <span>{lessons.length} lessons</span><span>{state.threshold}% load threshold</span>
        </div>
      </section>
      <section className="panel recommendation">
        <div className="eyebrow"><Layers3 size={18}/>{preview?'What-if simulator':'BION recommendation'}</div>
        {move ? <>
          <h2>{preview?'Compare the move':'Reassign one lesson'}</h2>
          {!preview ? <>
            <p>Move the {time(move.start)} lesson from <b>{names[0]}</b> to <b>{names[1]}</b> to balance their workloads.</p>
            <label className="pick"><CarFront size={19}/><span>{time(move.start)} – {time(move.end)} <em>·</em> Car 0{move.vehicleId}</span><ChevronDown size={16}/>
              <select value={choice} aria-label="Choose lesson" onChange={e=>select(Number(e.target.value))}>
                {candidates.map((m,i)=><option value={i} key={m.slotId}>{time(m.start)} – {time(m.end)} · Lesson #{m.slotId}</option>)}
              </select>
            </label>
            <div className="metrics">
              <div><small>Load gap</small><strong>{move.before.gapPp} <ArrowRight size={17}/> {move.after.gapPp} <em>pts</em></strong></div>
              <div><small>Est. cost reduction</small><strong>{price(move.deltaPaise==null?null:-move.deltaPaise)}</strong></div>
            </div>
            <button className="primary" onClick={()=>setPreview(true)}>Preview move <ArrowRight size={17}/></button>
          </> : <>
            <div className="compare">
              <span>Lesson #{move.slotId}</span><span>Current</span><span>Proposed</span>
              {['Load gap','Lesson cost','Pair cost'].map((label,i)=><div className="contents" key={label}>
                <b>{label}</b>{[move.before,move.after].map((v,j)=><span key={j}>{i===0?v.gapPp+' pts':price(i===1?v.lessonPaise:v.costPaise)}</span>)}
              </div>)}
            </div>
            <p className="detail">{move.totalMinutes} min · {move.lessonCount} lessons unchanged. {move.deltaPaise==null?'Rate unavailable.':'Costs are estimates only.'}</p>
            <div className="actions"><button className="secondary" onClick={()=>ask('decline')}>Decline</button>
              <button className="primary" disabled={!move.canApply} onClick={()=>ask('approve')}>Approve move <Check size={16}/></button></div>
            <button className="link center" onClick={()=>setPreview(false)}>Keep current schedule</button>
          </>}
        </> : <div className="empty"><CircleCheck size={32}/><h2>{applied?'Workload balanced':'No feasible move'}</h2><p>{state.message}</p></div>}
      </section>
    </div>
    <section className="panel schedule">
      <div className="scheduleTitle"><h2>Lesson schedule</h2><span><i/>{preview?'Proposed assignment':'Selected lesson'}</span></div>
      <div className="scroll"><div className="timegrid">
        <div/><div className="ticks">{['06','07','08','09','10','11','12'].map(t=><span key={t}>{t}:00</span>)}</div>
        {instructors.map((p,i)=><div className="contents" key={p.instructorId}>
          <b title={names[i]}><span className="initial">{initials[i]}</span>{names[i]}</b>
          <div className="track">
            {lessons.map(l=>{
              const index = candidates.findIndex(m=>m.slotId===l.id)
              const selected = l.id===move?.slotId
              if((preview&&selected?move.toId:l.instructorId)!==p.instructorId) return null
              const label = time(l.start)+' · Lesson #'+l.id
              return <button key={l.id} style={{left:((Date.parse(l.start)-Date.parse(state.window[0]))/21600000*100)+'%'}} title={label} aria-label={label} disabled={index<0} className={selected?'chosen':''}
                onClick={()=>select(index)}>{time(l.start)}</button>
            })}
          </div>
        </div>)}
      </div></div>
      <details className="why"><summary><Info size={16}/>Why this recommendation? <ChevronDown size={15}/></summary>
        <p>{move?.reason??state.message} Moves must improve the gap by at least 15 points without creating a new overload. Ties use comparable teaching cost, then booking and instructor IDs.</p>
        {blocked.map(b=><p key={b.slotId+'-'+b.toId}>#{b.slotId} · {b.reason}</p>)}
        <small>Snapshot {state.snapshotVersion} · 09 Jan 2030, 17:20 IST · {state.ruleVersion}</small>
      </details>
    </section>
    <section className="signals">
      <span><Route/> {exceptions.stranded} stranded lesson</span>
      <span><SlidersHorizontal/> {exceptions.unbilled} unbilled extras · {price(exceptions.potentialPaise)} potential</span>
      <span><CarFront/> Car {exceptions.fleet[0].vehicleId} · {exceptions.fleet[0].breakdowns} breakdowns</span>
    </section>
    <dialog ref={dialog}>
      <form onSubmit={e=>{e.preventDefault(); if(reason.trim()){dialog.current.close();decide(move,action,reason.trim())}}}>
        <h2>{action==='approve'?'Approve move':'Decline move'}</h2>
        <p>Lesson #{move?.slotId} · {move&&time(move.start)} IST · {names[0]} → {names[1]}</p>
        <label>Reason<textarea required autoFocus value={reason} maxLength={300} onChange={e=>setReason(e.target.value)}/></label>
        <small>Demo only. No live booking will change.</small>
        <div className="actions"><button type="button" className="secondary" onClick={()=>dialog.current.close()}>Cancel</button>
          <button className="primary" disabled={!reason.trim()}>Confirm {action==='approve'?'approval':'decline'}</button></div>
      </form>
    </dialog>
  </>
}
