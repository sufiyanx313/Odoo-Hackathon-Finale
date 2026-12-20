import {useState} from 'react'
import {day,date,rupees} from './common'

export function WeekChart({end=day(),items,unit,choose}){
  const [focus,setFocus]=useState(null)
  const days=Array.from({length:7},(_,i)=>{
    const d=day(Date.parse(end)-(6-i)*86400000)
    return {d,total:Number(items.find(row=>row.d===d)?.total||0)}
  })
  const peak=Math.max(1,...days.map(row=>row.total))
  const current=days.find(row=>row.d===focus)
  const amount=current?current.total:days.reduce((n,row)=>n+row.total,0)
  return <div className="weekPlot">
    <div className="plotLabel">{current?date(current.d):'7 days ending '+date(end)}
      <b>{amount} {amount===1&&unit==='enquiries'?'enquiry':unit}</b></div>
    <div className="plotColumns">{days.map(({d,total})=>
      <button type="button" key={d} aria-label={date(d)+' · '+total+' '+unit} aria-pressed={d===focus}
        onClick={()=>{setFocus(d===focus?null:d);choose?.(d)}}>
        <strong>{total}</strong><i style={{height:Math.max(2,total/peak*72)}}/>
        {new Date(d).toLocaleDateString('en-GB',{weekday:'short',timeZone:'Asia/Kolkata'})}
      </button>)}</div>
  </div>
}

export function SplitChart({title,items,currency=false}){
  const total=items.reduce((sum,[,value])=>sum+Number(value),0)
  const colors=['#087771','#d49243','#788ab5']
  return <div className="splitChart">
    <h3>{title}</h3>
    <div className="splitTrack">{items.map(([label,value],i)=><i key={label} style={{background:colors[i],width:(total?100*value/total:0)+'%'}}/>)}</div>
    <div className="splitLegend">{items.map(([label,value],i)=><span key={label}><i style={{background:colors[i]}}/>{label} <b>{currency?rupees(value):value}</b></span>)}</div>
  </div>
}
