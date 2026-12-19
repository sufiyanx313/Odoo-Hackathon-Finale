// Isolated local scenario calculator. No ERP routes, authentication or persistence.
const {forecast,validate}=require('../backend/src/bion-engine/growth.cjs')
const {example,time}=require('../backend/test/bion-engine/fixture.cjs')
const {analyze,recommend}=require('../backend/src/bion-engine/index.cjs')
function workload(values){
  validate('workload',values)
  const s=example()
  const {a,b,first,second}=values
  s.instructors[0].ratePaise=first*100
  s.instructors[1].ratePaise=second*100
  s.slots=[a,b].flatMap((count,i)=>Array.from({length:count},(_,j)=>({
    ...s.slots[i?7:0],id:(i?62:52)+j,learnerId:(i+1)*100+j,
    start:time(360+j*45),end:time(405+j*45)
  })))
  const {candidates,blocked,message}=recommend(s)
  const rows=analyze(s).instructors
  return {candidates,blocked,message,rows}
}
function install(server){
  server.middlewares.use('/__studio',async(req,res)=>{
    res.setHeader('Content-Type','application/json')
    res.setHeader('Cache-Control','no-store')
    try{
      if(req.method!=='POST'||req.headers['content-type']!=='application/json') throw Error()
      let body=''
      for await(const chunk of req){
        body+=chunk
        if(body.length>4096) throw Error()
      }
      const {key,values}=JSON.parse(body)
      res.end(JSON.stringify(key==='workload'?workload(values):forecast(key,values)))
    }catch{
      res.statusCode=422
      res.end(JSON.stringify({error:'Check the scenario inputs.'}))
    }
  })
}
module.exports={install,workload}
