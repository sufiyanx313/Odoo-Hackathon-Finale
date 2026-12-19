// Run from repo root. Generate owner-safe demonstration data outside the browser.
const fs = require('node:fs')
const { example } = require('./fixture.cjs')
const { analyze, recommend, simulate } = require('../../src/bion-engine/index.cjs')
const write = (file,data) => fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n')

function demo(s) {
  const { candidates, blocked, message } = recommend(s)
  return {
    ...analyze(s), blocked, message,
    candidates:candidates.map(({slotId,toId}) => simulate(s,{slotId,toId})),
    lessons:s.slots.map(({id,start,end,instructorId,vehicleId}) => ({id,start,end,instructorId,vehicleId})),
  }
}
const s = example()
write('docs/bion/example.json',{snapshot:s, analysis:analyze(s), recommendations:recommend(s),
  selection:{slotId:55,toId:2}, simulation:simulate(s,{slotId:55,toId:2})})
const cases = { standard:demo(s) }
s.instructors[1].ratePaise = null
cases.missing = demo(s)
s.instructors[1].ratePaise = 20000
s.instructors[1].leave = [s.window]
cases.leave = demo(s)
s.instructors[1].leave = []
s.slots.forEach(slot => {slot.wantsWoman = true})
cases.preference = demo(s)
for (const candidate of cases.standard.candidates) {
  const moved = example()
  moved.slots.find(slot => slot.id===candidate.slotId).instructorId = 2
  moved.snapshotVersion = 'example-revision-18'
  cases['applied'+candidate.slotId] = demo(moved)
}
write('frontend/src/fixtures/bion.json',cases)
