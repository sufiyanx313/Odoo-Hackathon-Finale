'use strict'
const rules = require('./rules.cjs')

function minute(iso) {
  const n = Date.parse(iso) / 60000
  if (!Number.isInteger(n) || !/(Z|[+-]\d\d:\d\d)$/.test(iso))
    throw new TypeError('Expected an offset timestamp at minute precision')
  return n
}

function interval([start, end]) {
  const range = [minute(start), minute(end)]
  if (range[0] >= range[1]) throw new RangeError('Empty or reversed interval')
  return range
}

function merge(ranges) {
  const result = []
  for (const [start, end] of ranges.sort((a,b) => a[0] - b[0])) {
    const last = result.at(-1)
    if (last && last[1] >= start) last[1] = Math.max(last[1], end)
    else result.push([start, end])
  }
  return result
}

const overlaps = ([a,b], [c,d]) => a < d && c < b
const covers = ([a,b], [c,d]) => a <= c && b >= d
const duration = ([start,end]) => end - start
const clip = ([a,b], [c,d]) => [Math.max(a,c), Math.min(b,d)]
const sum = values => values.reduce((n,v) => n + v, 0)

function prepare(snapshot) {
  const { date, window, now, instructors, slots, snapshotVersion, vehicleType } = snapshot
  const hours = interval([date+'T06:00:00+05:30', date+'T20:00:00+05:30'])
  const bounds = clip(interval(window), hours)
  const instant = Date.parse(now)
  if (!snapshotVersion || !vehicleType || duration(bounds) <= 0 ||
      !Number.isFinite(instant) || !/(Z|[+-]\d\d:\d\d)$/.test(now))
    throw new TypeError('Invalid snapshot metadata')
  const completed = bounds[1] * 60000 <= instant
  const seen = new Map()
  for (const slot of slots) {
    if (seen.has(slot.id) && JSON.stringify(seen.get(slot.id)) !== JSON.stringify(slot))
      throw new TypeError('Conflicting records for a booking')
    seen.set(slot.id, slot)
  }
  const bookings = [...seen.values()].filter(s => s.status === 'booked' || s.status === 'completed')
    .map(s => ({...s, range: interval([s.start,s.end])})).filter(s => overlaps(s.range,bounds))
  const rows = instructors.map(person => {
    const shifts = merge(person.shifts.map(interval).filter(r => overlaps(r,bounds)).map(r => clip(r,bounds)))
    const blocked = merge([...person.leave, ...person.blocks].map(interval))
    const capacity = sum(shifts.map(s => duration(s) - sum(blocked.filter(b => overlaps(b,s)).map(b => duration(clip(s,b))))))
    const teaching = bookings.filter(s => s.instructorId === person.id && s.teaching === true)
    const scheduled = teaching.filter(s => s.status === 'booked')
    const minutes = sum(scheduled.map(s => duration(clip(s.range,bounds))))
    const taught = sum(teaching.filter(s => s.status === 'completed').map(s => {
      if (!Number.isInteger(s.taughtMinutes) || s.taughtMinutes < 0 || !covers(bounds,s.range))
        throw new TypeError('Provide whole completed lessons with taught minutes')
      return s.taughtMinutes
    }))
    const evidence = {
      instructorId: person.id, capacity, minutes, taught,
      bookedPercent: capacity ? 100 * minutes / capacity : null,
      actualPercent: capacity && completed ? 100 * taught / capacity : null,
      overloaded: capacity > 0 && minutes * 100 >= rules.overloadPercent * capacity,
      bookingIds: scheduled.map(s => s.id),
    }
    return { person, shifts, blocked, scheduled, evidence }
  })
  const metadata = { date, window, vehicleType, asOf: now, snapshotVersion, ruleVersion: rules.version }
  return { metadata, instant, bounds, rows, bookings }
}

function analyze(snapshot) {
  const { metadata, rows } = prepare(snapshot)
  const { stranded, unbilled, potentialPaise, fleet } = snapshot.exceptions ?? {}
  return { ...metadata, threshold: rules.overloadPercent, instructors: rows.map(r => r.evidence),
    exceptions: { stranded, unbilled, potentialPaise,
      fleet: fleet?.map(({vehicleId, breakdowns, loggedCostPaise}) => ({vehicleId, breakdowns, loggedCostPaise})) } }
}

module.exports = { analyze, prepare, covers, overlaps, duration }
