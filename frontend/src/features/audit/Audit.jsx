import {useState} from 'react'
import {useSearchParams} from 'react-router-dom'
import {ChevronDown,History} from 'lucide-react'
const pageSize = 5
export default function Audit({events}) {
  const [params,setParams] = useSearchParams()
  const [limit,setLimit] = useState(pageSize)
  const filters = ['date','actor','entity','decision','action']
  const rows = events.filter(event=>filters.every(k=>!params.get(k)||event[k]===params.get(k)))
  function update(k,value) {
    const next = new URLSearchParams(params)
    if(value) next.set(k,value)
    else next.delete(k)
    setParams(next,{replace:true})
    setLimit(pageSize)
  }
  return <>
    <div className="title"><h1>Audit trail</h1><span>Operational history · IST</span></div>
    <div className="filters">
      {filters.map(k=><label key={k}>{k}
        {k==='date'?<input type="date" value={params.get(k)||''} onChange={e=>update(k,e.target.value)}/>:
        <select value={params.get(k)||''} onChange={e=>update(k,e.target.value)}>
          <option value="">All</option>
          {[...new Set(events.map(e=>e[k]).filter(Boolean))].map(v=><option key={v}>{v}</option>)}
        </select>}
      </label>)}
      <button className="link" onClick={()=>{setParams({});setLimit(pageSize)}}>Clear filters</button>
    </div>
    <section className="panel audit">
      {!rows.length && <p>No events match these filters.</p>}
      {rows.slice(0,limit).map(e=><details key={e.request+e.entity}>
        <summary><History size={19}/><b>{e.action}</b><span>{e.entity} · {e.id}</span><span>{e.actor}</span>
          <span>{e.date} &nbsp; {e.time}</span><ChevronDown size={16}/></summary>
        <div className="entry">
          <strong>{e.field} &nbsp; {e.before} → {e.after}</strong>
          <p>{e.reason}</p>
          {e.decision && <p>Lesson #{e.slot} · {e.evidence} {e.delta==null?'Rate unavailable.':'Estimated change ₹'+e.delta/100}</p>}
          <small>{[e.request,e.decision,e.rule,e.snapshot].filter(Boolean).join(' · ')}</small>
        </div>
      </details>)}
      {rows.length>limit && <button className="link" onClick={()=>setLimit(limit+pageSize)}>Load older events</button>}
    </section>
  </>
}
