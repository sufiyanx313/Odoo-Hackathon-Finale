const { test } = require('node:test')
const assert = require('node:assert/strict')
const { time, range, example } = require('./fixture.cjs')
const { analyze, recommend, simulate } = require('../../src/bion-engine/index.cjs')
const preview = s => simulate(s,{slotId:55,toId:2})

test('plan §2.4, sample move is first, repeatable and read only', () => {
  const s = example(), copy = structuredClone(s)
  const a = preview(s)
  assert.equal(recommend(s).candidates[0].slotId,55)
  assert.deepEqual(a.before,{minutes:[315,135], load:[87.5,37.5], gapPp:50, costPaise:171000, lessonPaise:18000})
  assert.deepEqual(a.after,{minutes:[270,180], load:[75,50], gapPp:25, costPaise:168000, lessonPaise:15000})
  assert.deepEqual([a.totalMinutes,a.lessonCount,a.deltaPaise],[450,10,-3000])
  assert.deepEqual(preview(s),a)
  assert.deepEqual(s,copy)
})

test('clip, union, subtract once, deduplicate, exclude non-teaching and displaced records', () => {
  const s = example()
  s.window = range(240,720)
  Object.assign(s.instructors[0],{shifts:[range(300,600),range(500,750)],leave:[range(400,420)],blocks:[range(410,430)]})
  s.slots.push({...s.slots[0]})
  s.slots[0].status = s.slots.at(-1).status = 'cancelled'
  s.slots[1].status = 'displaced'
  s.slots[2].teaching = false
  s.slots.push({...s.slots[3]})
  const a = analyze(s).instructors[0]
  assert.deepEqual([a.capacity,a.minutes,a.actualPercent],[330,180,null])
})
test('completed utilization uses taught minutes, never future bookings', () => {
  const s = example()
  s.now = time(725)
  Object.assign(s.slots[0],{status:'completed', taughtMinutes:36})
  const a = analyze(s).instructors[0]
  assert.deepEqual([a.actualPercent,a.minutes],[10,270])
  assert.equal(recommend(s).candidates.length,0)
})
test('capacity zero is N/A and cannot receive a transfer', () => {
  const s = example()
  s.instructors[1].leave.push(s.window)
  assert.equal(analyze(s).instructors[1].bookedPercent,null)
  assert.equal(preview(s).code,'NO_CAPACITY')
})
test('85% threshold inclusive with no rounding', () => {
  const s = example()
  s.slots[6].end = time(666)
  assert.equal(preview(s).canApply,true)
  s.slots[6].end = time(665)
  assert.equal(recommend(s).candidates.length,0)
})
test('15 point improvement inclusive, three hours inclusive', () => {
  const s = example()
  s.now = time(315)
  s.slots[3].end = time(522)
  s.slots[6].end = time(690)
  assert.equal(preview(s).reliefPp,15)
  s.slots[3].end = time(521)
  assert.equal(preview(s).code,'LOW_RELIEF')
  s.now = time(316)
  assert.equal(preview(s).code,'LEAD_TIME')
})
test('ties use cost then IDs, incomplete costs skip tie-break', () => {
  const s = example()
  s.instructors.push({...s.instructors[1], id:3, ratePaise:18000})
  for (const slot of s.slots.slice(7)) s.slots.push({...slot,id:slot.id+20, instructorId:3, learnerId:slot.id,vehicleId:10})
  for (const slot of s.slots.slice(0,7)) slot.candidates[3] = slot.candidates[2]
  assert.equal(recommend(s).candidates[0].toId,3)
  s.instructors[1].ratePaise = null
  assert.equal(recommend(s).candidates[0].toId,2)
  assert.equal(preview(s).after.costPaise,null)
  assert.deepEqual(preview(s).warnings,['RATE_UNAVAILABLE'])
})
for (const [code, change] of Object.entries({
  INCIDENT:s => s.incident=true,
  NOT_ROAD:s => s.kind='trial',
  CONTINUITY:s => s.continuity=true,
  RESOURCE:s => s.vehicleAvailable=false,
  PREFERENCE:s => s.wantsWoman=true,
  PICKUP:s => s.candidates[2].pickup=false,
  TRAVEL_REVIEW:s => delete s.candidates[2].pickup,
  ERP_CHECK:s => s.candidates[2].eligible=false,
  BLOCKED:(_,p) => p.leave.push(range(500,501)),
  SHIFT:(_,p) => p.shifts=[range(360,539)],
  INACTIVE:(_,p) => p.active=false,
  QUALIFICATION:(_,p) => p.qualified=[],
  NEW_OVERLOAD:(_,p) => p.shifts=[range(360,550)],
  CONFLICT:(_,p,s) => s.slots.at(-1).end=time(496),
})) test('reject '+code, () => {
  const s = example()
  change(s.slots[3],s.instructors[1],s)
  assert.equal(preview(s).code,code)
  assert.equal(preview(s).canApply,false)
})
test('only ignore the source booking for shared vehicle and learner', () => {
  for (const key of ['vehicleId','learnerId']) {
    const s = example()
    s.slots.push({...s.slots[3],id:100,instructorId:9,vehicleId:44,learnerId:88,[key]:s.slots[3][key]})
    assert.equal(preview(s).code,'CONFLICT')
  }
})
test('no option and arbitrary selection cannot apply', () => {
  const s = example()
  s.instructors.pop()
  assert.match(recommend(s).message,/No other/)
  assert.equal(simulate(s,{slotId:900,toId:8}).canApply,false)
})
