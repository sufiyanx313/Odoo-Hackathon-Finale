const time = n => '2030-01-10T'+String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')+':00+05:30'
const range = (a,b) => [time(a), time(b)]

function example() {
  const instructors = [1,2].map(id => ({
    id, qualified:['car'], woman:id===1, active:true, shifts:[range(360,720)], leave:[], blocks:[],
    ratePaise:id===1 ? 24000 : 20000,
  }))
  const slots = instructors.flatMap(({id}) => Array.from({length:id===1 ? 7 : 3}, (_,i) => ({
    id: (id===1 ? 52 : 62)+i, learnerId:id*100+i, instructorId:id, vehicleId:id+6, vehicleType:'car',
    start:time(360+i*45), end:time(405+i*45), teaching:true, status:'booked', kind:'road',
    incident:false, continuity:false, wantsWoman:false, vehicleAvailable:true,
    candidates:{ [3-id]:{eligible:true, pickup:true} },
  })))
  return {
    now:'2030-01-09T17:20:00+05:30', snapshotVersion:'example-revision-17', date:'2030-01-10',
    window:range(360,720), vehicleType:'car', instructors, slots,
    exceptions:{stranded:1,unbilled:2,potentialPaise:140000,fleet:[{vehicleId:12,breakdowns:2,loggedCostPaise:350000}]},
  }
}
module.exports = { time, range, example }
