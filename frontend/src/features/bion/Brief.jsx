import {stamp,rupees} from '../../live/common'

export function Evidence({context,model,values,labels}){
  if(!context)return null
  const metrics={
    fleet:['Recorded costs',['Fuel',values.fuel],['Service and repairs',values.repair]],
    workload:['Morning lessons',[labels.a,values.a],[labels.b,values.b]],
    skills:['Average assessment · out of 5',['Steering',values.steering],['Parking',values.parking],[labels.hill||'Hill start',values.hill]],
    leakage:['Amounts to review',['Invoice balances',values.dues],['Unbilled extras',values.unbilled*values.charge]]
  }
  if(metrics[model]){
    const [heading,...rows]=metrics[model]
    const peak=model==='skills'?5:Math.max(1,...rows.map(([,value])=>value))
    return <div className="evidence"><h3>{heading}</h3>
      {rows.map(([label,value],i)=><div className="demandLine" key={i}><span>{label}</span>
        <meter min="0" max={peak} value={Number(value)}/>
        <b>{value===''?'—':['fleet','leakage'].includes(model)?rupees(value):value}</b></div>)}
    </div>
  }
  const {market,course,leads,previous,converted,waiting,fee}=context
  const peak=Math.max(leads,previous,1)
  return <div className="evidence">
    <h3>{course} · Enquiries</h3>
    {[[previous,'Prior 30 days'],[leads,'Last 30 days']].map(([count,label])=>
      <div className="demandLine" key={label}><span>{label}</span><meter min="0" max={peak} value={count}/><b>{count}</b></div>)}
    <p>{converted} enrolled · {waiting} still open</p>
    {['capacity','conversion','hiring','pricing'].includes(model)&&
      (market?<div className="benchmark">
        <h3>Pune · {market.package}</h3>
        <strong>{rupees(market.low)} – {rupees(market.high)}</strong>
        <p>Our fee is {rupees(fee)}. Package length and inclusions may differ.</p>
        <a className="link" href={market.source} target="_blank" rel="noreferrer">SS Driving School ↗</a>
        <small>Checked {stamp(market.checked)} IST</small>
      </div>:<small>Local fee list unavailable. Using school records.</small>)}
  </div>
}

function narrative(model,v,data,context,labels){
  const change=data.proposed-data.current
  const {market,leads,previous,waiting}=context
  const trend=leads===previous?'Enquiries held steady.':'Enquiries '+(leads>previous?'rose':'fell')+' from '+previous+' to '+leads+' over two 30-day periods.'
  switch(model){
    case 'capacity':{
      const seats=Math.floor(v.slots/v.lessons)
      if(!seats)return 'Keep the current batch size. You need '+(v.lessons-v.slots)+' more compatible lesson slots to offer one full course.'
      if(!v.demand)return 'There is space for '+seats+' full '+(seats===1?'course':'courses')+'. Reconnect with previous enquiries before extending instructor shifts.'
      return trend+' Offer trial times to '+Math.min(seats,v.demand)+' interested learners. If they enrol, existing shifts could support '+rupees(change)+' in extra billings. Confirm pickup and time preferences first.'
    }
    case 'conversion':
      if(!waiting)return 'There are no open leads in this cohort. Review lost enquiries before setting another follow-up target.'
      if(!v.places)return 'Keep a waiting list for the '+waiting+' open enquiries. Confirm teaching capacity before promising a start date.'
      return trend+' Contact the '+waiting+' open enquiries with specific start dates. '+(change>0?'Reaching '+v.target+'% conversion could add '+rupees(change)+' in course billings.':'Check which enquiries are ready to book before revising the target.')
    case 'leakage':
      if(!change)return 'No outstanding bills or unbilled extras were found. Check the ledger again after the next lesson cycle.'
      return 'Up to '+rupees(change)+' could be collected. '+(v.dues?'Review '+rupees(v.dues)+' in existing balances first. ':'')+(v.unbilled?'Verify '+v.unbilled+' extra lessons before issuing invoices. ':'')+'Actual collections depend on payment.'
    case 'fleet':
      return 'Recorded running costs are '+rupees((v.fuel+v.repair)/v.hours)+' per teaching hour. '+(change<0?'Test a fuel-saving route for one month. A 10% fuel cut would save '+rupees(-change)+' at the same hours. Compare receipts before expanding it.':'Review maintenance history before changing vehicles. The fuel scenario shows no saving.')
    case 'hiring':
      if(!v.demand)return trend+' Current capacity covers the open enquiries. Keep the existing roster and check again when the waiting list grows.'
      return 'The shortfall is '+v.demand+' course places. '+(change>0?'Confirm vehicle availability and learner commitments before adding a shift. After teaching pay, up to '+rupees(change)+' could remain before overheads.':'Keep the current roster. Expected fees do not cover the added teaching cost.')
    case 'skills':{
      const plan=data.rows.filter(([,n])=>parseInt(n)>0).map(([k,n])=>k.split(' · ')[0]+' ('+parseInt(n)+')')
      return plan.length?'Focus the next practice sessions on '+plan.join(', ')+'. Check individual scores before assigning each lesson and reassess after practice.':data.advice
    }
    case 'pricing':
      if(v.proposed===v.fee)return trend+' Keep the fee at '+rupees(v.fee)+'. '+(market&&v.fee>market.high?'The local listing tops out at '+rupees(market.high)+'. Explain the included services before testing a premium.':'Confirm interest at the current price before testing an increase.')
      return change>0?'Pilot '+rupees(v.proposed)+' with the next batch. If demand holds, monthly billings could rise by '+rupees(change)+'. Monitor accepted quotes before rolling it out.':'Keep the current fee. Available places limit the potential gain from a price increase.'
    case 'workload':{
      const move=data.candidates[0]
      if(!move)return 'Keep the current allocation. No tested single transfer meets the shift rules. Check leave and slot availability before changing the roster.'
      return 'Test moving one lesson from '+labels.a+' to '+labels.b+'. The modelled load gap falls from '+move.before.gapPp+' to '+move.after.gapPp+' points. Verify the actual timetable before reassigning.'
    }
  }
}

export function Brief({model,suggestion,context,data}){
  const report=narrative(model,suggestion.values,data,context||{},suggestion.labels)
  const words=report.split(' ')
  return <section className="brief">
    <h3>BION recommendation</h3>
    <p>{words.map((word,i)=><span key={i} style={{animationDelay:i*1300/words.length+'ms'}}>{word} </span>)}</p>
  </section>
}
