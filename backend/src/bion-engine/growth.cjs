'use strict'

// What-if inputs are whole counts, percentages or INR. These scenarios never
// authorize operational changes or infer demand from an assumed price.
const money = n => '₹'+n.toLocaleString('en-IN',{maximumFractionDigits:2})
const change = (label,current,proposed,advice,rows,unit='₹') =>
  ({label,current,proposed,advice,rows,unit})
const bounded = (target,capacity) => Math.min(target,capacity)

const models = {
  capacity({slots,lessons,demand,fee}) {
    const seats = Math.floor(slots/lessons)
    const extra = bounded(demand,seats)
    return change('Potential course billings',0,extra*fee,
      !extra ? 'Check available lesson slots and demand before offering a batch.' :
      'Offer '+extra+' course places.'+(demand>seats?' Waitlist '+(demand-seats)+' more until slots open.':' Confirm interest before adding a batch.'),
      [['Available lesson slots',slots],['Full courses that fit',seats],['Slots left after allocation',slots-extra*lessons]])
  },
  conversion({leads,rate,target,fee,places,counts}) {
    const current = counts?.current ?? Math.floor(leads*rate/100)
    const requested = counts?.requested ?? Math.floor(leads*target/100)
    const projected = bounded(requested,current+places)
    return change('Monthly course billings',current*fee,projected*fee,
      projected>current?'Prioritise overdue enquiries. The target needs '+(projected-current)+' more enrolments.':
      'No extra seats filled. Check the conversion target and course capacity.',
      [['Current enrolments',current],['At target conversion',requested],['After capacity limit',projected]])
  },
  fleet({fuel,repair,newFuel,newRepair,finance,hours}) {
    const before=fuel+repair, after=newFuel+newRepair+finance
    return change('Monthly running cost',before,after,
      after<before?'Compare a replacement quote against '+money(before-after)+' monthly savings. Check upfront costs separately.':
      'Keep the current vehicle on cost grounds. The alternative offers no monthly saving.',
      [['Current cost / teaching hour',money(before/hours)],['Proposed cost / teaching hour',money(after/hours)],['Monthly saving',money(before-after)]])
  },
  hiring({demand,places,fee,pay,other}) {
    const n=bounded(demand,places)
    const net=n*fee-pay-other
    const min=Math.ceil((pay+other)/fee)
    return change('Additional monthly contribution',0,net,
      net>0?'Consider adding a shift once '+min+' enrolments are confirmed.':
      'Hold the hire until confirmed demand and capacity cover the added costs.',
      [['Extra enrolments',n],['Course billings',money(n*fee)],['Break-even enrolments',min]])
  },
  leakage({unbilled,charge,dues,recovery}) {
    const extras=unbilled*charge
    const total=extras+dues
    return change('Potential collections',0,Math.round(total*recovery)/100,
      total?'Review completed extras before invoicing. Follow up on existing balances separately.':
      'No unbilled extras or unpaid invoices to review.',
      [['Unbilled lesson value',money(extras)],['Already invoiced and unpaid',money(dues)],['Total to review',money(total)]])
  },
  skills({remaining,parking,hill,steering,goal}) {
    const deficits=[['Reverse parking',parking],['Hill starts',hill],['Steering',steering]]
      .map(([name,score])=>({name,gap:Math.max(0,goal-score),sessions:0}))
    const count=deficits.filter(x=>x.gap).length
    const sum=deficits.reduce((a,b)=>a+b.gap,0)
    // Weighted allocation with a stable tie order. No predicted marks or pass claims.
    if(sum) for(let i=1;i<=remaining;i++){
      const priority=x=>i*x.gap-x.sessions*sum
      const next=deficits.reduce((a,b)=>priority(a)>=priority(b)?a:b)
      next.sessions++
    }
    return change('Focused practice lessons',0,sum?remaining:0,
      !count?'All three skills meet the target. Use a mixed practice route.':
      !remaining?'Ask the instructor to review extra practice.':
      'Split the remaining lessons by skill gap. Reassess before the test.',
      deficits.map(x=>[x.name+' · '+x.gap+' below target',x.sessions+' lessons']),'lessons')
  },
  pricing({fee,count,proposed,expected,capacity}) {
    const enrolled=bounded(expected,capacity)
    const target=Math.ceil(fee*count/proposed)
    return change('Monthly course billings',fee*count,proposed*enrolled,
      proposed*enrolled>fee*count?'Pilot the new price with a small batch. Verify demand and delivery costs.':
      'Keep the current price unless confirmed demand improves.',
      [['Expected enrolments',expected],['Seats filled after capacity cap',enrolled],['Seats to match current billings',target]])
  }
}

const limits = {
  capacity:[['slots',0],['lessons',1],['demand',0],['fee',1]],
  conversion:[['leads',0],['rate',0,100],['target',0,100],['fee',1],['places',0]],
  fleet:[['fuel',0],['repair',0],['newFuel',0],['newRepair',0],['finance',0],['hours',1]],
  hiring:[['demand',0],['places',0],['fee',1],['pay',0],['other',0]],
  leakage:[['unbilled',0],['charge',0],['dues',0],['recovery',0,100]],
  skills:[['remaining',0,100],['parking',1,5],['hill',1,5],['steering',1,5],['goal',1,5]],
  pricing:[['fee',1],['count',0],['proposed',1],['expected',0],['capacity',0]],
  workload:[['a',0,8],['b',0,8],['first',0],['second',0]]
}
function validate(key,values) {
  if (!Object.hasOwn(limits,key) || !values) throw new RangeError('Unknown scenario')
  for (const [name,min,max=1000000] of limits[key]) {
    const n=values[name]
    if (!Number.isSafeInteger(n)||n<min||n>max) throw new RangeError(name)
  }
}
function forecast(key,values) {
  validate(key,values)
  return models[key](values)
}
module.exports={forecast,validate}
