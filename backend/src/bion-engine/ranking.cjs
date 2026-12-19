'use strict'
const rules = require('./rules.cjs')
const { prepare, covers, overlaps } = require('./analysis.cjs')
const { compare } = require('./simulation.cjs')

const reasons = {
  NOT_ROAD:'Only booked road lessons in this vehicle group qualify.',
  LEAD_TIME:'The lesson starts in less than three hours.',
  OUTSIDE_WINDOW:'The whole lesson must fit in the selected window.',
  INCIDENT:'Incident clearance is missing.',
  CONTINUITY:'This learner requires the same instructor or has no transfer clearance.',
  RESOURCE:'The current vehicle or instructor is unavailable or unqualified.',
  INACTIVE:'The replacement is inactive.',
  NO_CAPACITY:'No available shift minutes.',
  QUALIFICATION:'The instructor lacks the required vehicle qualification.',
  PREFERENCE:'Instructor preference is not satisfied or is unknown.',
  SHIFT:'The shift does not cover the full lesson.',
  BLOCKED:'Leave or blocked time overlaps the lesson.',
  CONFLICT:'An instructor, vehicle or learner booking overlaps.',
  PICKUP:'Pickup is not feasible.',
  TRAVEL_REVIEW:'Travel information is missing. Review the pickup before applying.',
  ERP_CHECK:'Scheduling clearance is missing or failed.',
  NEW_OVERLOAD:'The move would leave the replacement at or above the load threshold.',
  LOW_RELIEF:'The gap would fall by less than 15 percentage points.',
}

function sourceIssue(ctx, from, s) {
  if (s.kind !== 'road' || s.vehicleType !== ctx.metadata.vehicleType) return 'NOT_ROAD'
  if (s.range[0]*60000 - ctx.instant < rules.leadMinutes*60000) return 'LEAD_TIME'
  if (!covers(ctx.bounds,s.range)) return 'OUTSIDE_WINDOW'
  if (s.incident !== false) return 'INCIDENT'
  if (s.continuity !== false) return 'CONTINUITY'
  if (!from.person.active || !from.person.qualified.includes(s.vehicleType) ||
      s.vehicleAvailable !== true || s.vehicleId == null || s.learnerId == null) return 'RESOURCE'
}

function replacementIssue(ctx, to, s) {
  const p = to.person
  if (p.active !== true) return 'INACTIVE'
  if (!to.evidence.capacity) return 'NO_CAPACITY'
  if (!p.qualified.includes(s.vehicleType)) return 'QUALIFICATION'
  if (s.wantsWoman !== false && !(s.wantsWoman === true && p.woman === true)) return 'PREFERENCE'
  if (!to.shifts.some(r => covers(r,s.range))) return 'SHIFT'
  if (to.blocked.some(r => overlaps(r,s.range))) return 'BLOCKED'
  if (ctx.bookings.some(b => b.id !== s.id && overlaps(b.range,s.range) &&
      (b.instructorId === p.id || b.learnerId === s.learnerId || b.vehicleId === s.vehicleId))) return 'CONFLICT'
  const facts = s.candidates?.[p.id]
  if (facts?.pickup === false) return 'PICKUP'
  if (facts?.pickup !== true) return 'TRAVEL_REVIEW'
  if (facts.eligible !== true) return 'ERP_CHECK'
}

function recommend(snapshot) {
  const ctx = prepare(snapshot)
  const options = [], blocked = []
  for (const from of ctx.rows.filter(r => r.evidence.overloaded)) {
    for (const s of from.scheduled) {
      const issue = sourceIssue(ctx,from,s)
      const reject = (code,toId=null) => blocked.push({
        slotId:s.id, fromId:from.person.id, toId, code, reason:reasons[code],
        review:code === 'TRAVEL_REVIEW', canApply:false,
      })
      if (issue) { reject(issue); continue }
      for (const to of ctx.rows) {
        if (to === from) continue
        const problem = replacementIssue(ctx,to,s)
        if (problem) { reject(problem,to.person.id); continue }
        const move = compare(from,to,s)
        if (move.code) reject(move.code,to.person.id)
        else options.push(move)
      }
    }
  }
  // A mixed-rate sort must remain transitive even with three or more equal relief scores.
  const costsKnown = options.every(o => o.costOrder !== null)
  options.sort((a,b) => b.relief*a.denominator - a.relief*b.denominator ||
    (costsKnown ? a.costOrder-b.costOrder : 0) ||
    a.result.slotId-b.result.slotId || a.result.toId-b.result.toId)
  const candidates = options.map(o => o.result)
  const message = candidates.length ? candidates[0].reason :
    blocked[0]?.reason ?? (ctx.rows.some(r => r.evidence.overloaded) ?
      'No other instructor in the comparison group.' : 'No instructor reached the load threshold.')
  return { ...ctx.metadata, candidates, blocked, message }
}

module.exports = { recommend }
