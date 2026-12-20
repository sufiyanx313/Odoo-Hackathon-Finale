const {forecast,validate}=require('../bion-engine/growth.cjs')
const {analyze,recommend}=require('../bion-engine/index.cjs')

// The custom shift is a what-if schedule, never an authorization to move a slot.
module.exports=function scenario({key,values,thirdSkill,counts}){
  if(key!=='workload'){
    if(key==='conversion'&&counts){
      const {current,requested}=counts
      if(!Number.isInteger(current)||!Number.isInteger(requested)||current<0||
        requested<current||requested>values.leads)throw RangeError('Invalid enrolment counts')
      values={...values,counts:{current,requested}}
    }
    const result=forecast(key,values)
    if(key==='skills'&&thirdSkill==='Balance')result.rows[1][0]=result.rows[1][0].replace('Hill starts','Balance')
    return result
  }
  validate(key,values)
  const now=new Date()
  const date=new Date(+now+29.5*3600000).toISOString().slice(0,10)
  const time=n=>date+'T'+String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')+':00+05:30'
  const window=[time(360),time(720)]
  const instructors=[values.first,values.second].map((rate,i)=>({
    id:i+1,active:true,qualified:['car'],shifts:[window],blocks:[],leave:[],ratePaise:100*rate
  }))
  const slots=[values.a,values.b].flatMap((count,i)=>Array.from({length:count},(_,j)=>({
    id:i*10+j+1,learnerId:i*10+j+1,vehicleId:i+1,instructorId:i+1,vehicleType:'car',
    start:time(360+j*45),end:time(405+j*45),kind:'road',teaching:true,status:'booked',
    incident:false,continuity:false,wantsWoman:false,vehicleAvailable:true,candidates:{[2-i]:{eligible:true,pickup:true}}
  })))
  const snapshot={now:now.toISOString(),date,window,vehicleType:'car',snapshotVersion:'hypothetical',slots,instructors}
  const {candidates,blocked,message}=recommend(snapshot)
  return {candidates,blocked,message,rows:analyze(snapshot).instructors}
}
