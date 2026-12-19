const test = require('node:test')
const assert = require('node:assert/strict')
const {forecast}=require('../../src/bion-engine/growth.cjs')

test('capacity is bounded by complete courses and demand',()=>{
  const data={slots:239,lessons:20,demand:12,fee:7500}
  assert.equal(forecast('capacity',data).proposed,82500)
  assert.equal(forecast('capacity',{...data,demand:2}).proposed,15000)
})
test('conversion respects available seats and falling demand',()=>{
  const data={leads:200,rate:60,target:70,places:2,fee:7500}
  const a=forecast('conversion',data)
  assert.equal(a.proposed-a.current,15000)
  assert.equal(forecast('conversion',{...data,target:50}).proposed,750000)
})
test('financing can outweigh maintenance savings',()=>{
  const a=forecast('fleet',{fuel:18000,repair:12000,newFuel:14000,newRepair:4000,finance:15000,hours:100})
  assert.equal(a.proposed-a.current,3000)
})
test('hiring cannot monetize unmet demand beyond capacity',()=>{
  const a=forecast('hiring',{demand:10,places:3,fee:7500,pay:25000,other:10000})
  assert.equal(a.proposed,-12500)
  assert.equal(a.rows[2][1],5)
})
test('unbilled and overdue items get one recovery factor',()=>{
  const a=forecast('leakage',{unbilled:12,charge:450,dues:1000,recovery:50})
  assert.equal(a.proposed,3200)
})
test('weighted skill practice stays within remaining lessons',()=>{
  const s={remaining:3,parking:2,hill:3,steering:5,goal:4}
  assert.deepEqual(forecast('skills',s).rows.map(r=>r[1]),['2 lessons','1 lessons','0 lessons'])
  assert.equal(forecast('skills',{...s,goal:2}).proposed,0)
})
test('price scenario caps seats and rounds break-even up',()=>{
  const a=forecast('pricing',{fee:7500,count:100,proposed:7000,expected:115,capacity:108})
  assert.equal(a.proposed-a.current,6000)
  assert.equal(a.rows[2][1],108)
})
test('invalid numbers and unknown calculators fail closed',()=>{
  for(const n of [0,-1,Infinity,1.5,'20'])assert.throws(()=>forecast('capacity',{slots:100,lessons:n,demand:40,fee:7500}),RangeError)
  assert.throws(()=>forecast('constructor',{}),RangeError)
})
