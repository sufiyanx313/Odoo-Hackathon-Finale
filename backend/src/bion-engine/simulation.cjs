'use strict'
const rules = require('./rules.cjs')
const { duration } = require('./analysis.cjs')

function compare(from, to, slot) {
  const a = from.evidence, b = to.evidence
  const length = duration(slot.range)
  const x = from.person.ratePaise, y = to.person.ratePaise
  const known = [x,y].every(n => Number.isSafeInteger(n) && n >= 0)
  const denominator = a.capacity * b.capacity
  // Retain integer numerators for policy gates and ordering. Round money once per estimate.
  const gap = (m,n) => 100 * Math.abs(m*b.capacity - n*a.capacity)
  const beforeGap = gap(a.minutes,b.minutes)
  const afterGap = gap(a.minutes-length,b.minutes+length)
  const relief = beforeGap - afterGap
  if ((b.minutes + length)*100 >= rules.overloadPercent*b.capacity) return { code:'NEW_OVERLOAD' }
  if (relief < rules.minimumRelief*denominator) return { code:'LOW_RELIEF' }
  function state(m,n,g,rate) {
    return {
      minutes:[m,n], load:[100*m/a.capacity, 100*n/b.capacity], gapPp:g/denominator,
      costPaise:known ? Math.round((x*m+y*n)/60) : null,
      lessonPaise:known ? Math.round(rate*length/60) : null,
    }
  }
  const before = state(a.minutes,b.minutes,beforeGap,x)
  const after = state(a.minutes-length,b.minutes+length,afterGap,y)
  return { relief, denominator, costOrder:known ? (y-x)*length : null,
    result:{
      slotId:slot.id, vehicleId:slot.vehicleId, fromId:a.instructorId, toId:b.instructorId,
      start:slot.start, end:slot.end, before, after, reliefPp:relief/denominator,
      lessonCount:a.bookingIds.length+b.bookingIds.length, totalMinutes:a.minutes+b.minutes,
      deltaPaise:known ? after.costPaise-before.costPaise : null,
      warnings:known ? [] : ['RATE_UNAVAILABLE'], canApply:true,
      reasonCode:'LOAD_RELIEF',
      reason:'Both instructors qualify. The learner, car, pickup and time stay the same. The load gap falls by ' +
        Number((relief/denominator).toFixed(2)) + ' percentage points.',
    } }
}
module.exports = { compare }
