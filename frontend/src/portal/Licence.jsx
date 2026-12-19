import {useState} from 'react'
import {useDesk,Sheet,Modal,Field,Table} from './shared'
import {Booking} from './Schedule'
import {active,date,plus,expiry,today,ahead} from './data'

const questions=[
  ['What does an octagonal red sign mean?',['Stop','Slow down','No parking'],0],
  ['When should you check your blind spot?',['Only at night','Before changing lanes','Only when parking'],1],
  ['What does a triangular warning sign indicate?',['A parking bay','A toll booth','A hazard ahead'],2],
  ['A pedestrian is using a zebra crossing. What should you do?',['Stop and let them cross','Sound the horn','Pass behind them'],0],
  ['Before starting a journey, which restraint should you fasten?',['Handbrake','Seat belt','Steering lock'],1]
]
export function Quiz(){
  const {s,change}=useDesk()
  const [answers,set]=useState([])
  const [done,finish]=useState(false)
  const q=questions[answers.length]
  const score=s.people[0].quiz
  function choose(i){
    const next=[...answers,i]
    set(next)
    if(next.length===questions.length){
      const result=next.filter((v,k)=>v===questions[k][2]).length*100/questions.length
      change('Priya Joshi · Practice quiz '+result+'%',u=>{
        u.people[0].quiz=result
        u.people[0].history.unshift('Practice quiz · '+result+'%')
      },['office','learner','parent'])
      finish(true)
    }
  }
  return <section className="sheet quiz">
    <div className="kicker">{done?'Quiz result':'Road rules · '+(answers.length+1)+' / '+questions.length}</div>
    <progress value={answers.length} max={questions.length}/>
    {done?<><h2>{score}% · {score>=80?'Ready for the test':'Keep practising'}</h2>
      {answers.map((a,i)=>a!==questions[i][2]&&<p key={i}>{questions[i][0]} <b>{questions[i][1][questions[i][2]]}</b></p>)}
      <button className="primary" onClick={()=>{set([]);finish(false)}}>Try again</button></>:<>
      <h2>{q[0]}</h2>{q[1].map((a,i)=><button className="secondary" key={a} onClick={()=>choose(i)}>{a}</button>)}</>}
  </section>
}

export function Licence(){
  const {s,change,role}=useDesk()
  const [edit,open]=useState(null)
  const close=()=>open(null)
  const learner=role==='learner'
  const p=edit?.p
  const person=s.people[p]
  const rows=s.people.flatMap((who,i)=>{
    if(learner&&i!==0)return []
    const test=s.bookings.findIndex(b=>b.p===i&&b.kind==='RTO'&&active(b))
    const end=who.ll&&expiry(who.ll)
    const passed=who.stage==='Passed'||who.stage==='DL issued'
    const action=(type,label)=><button className="link" onClick={()=>open({type,p:i,test})}>{label}</button>
    return [[who.name,who.stage,who.ll?date(plus(who.ll,30)):'—',end?<span className={end<=plus(today,30)&&!passed?'warn':''}>{date(end)}</span>:'—',
      test>=0?date(s.bookings[test].day)+' · '+s.bookings[test].start:who.attempts.length+' attempts',
      learner?(passed&&!who.review?action('review','Leave review'):who.review?'Reviewed':'—'):
      <div className="inlineActions">
        {!passed&&test<0&&action('issue','Update LL')}
        {who.ll&&!passed&&test<0&&action('book','Book test')}
        {test>=0&&action('result','Record result')}
        {who.stage==='Retest'&&action('extra','Add lesson')}
        {who.stage==='Passed'&&action('dl','Issue DL')}
      </div>]]
  })
  return <>
    <Sheet title="Driving test window"><Table labels={['Learner','Stage','Eligible from','LL expiry','Test','Action']} rows={rows}/></Sheet>
    {edit?.type==='book'&&<Booking kind="RTO" person={p} day={plus(person.ll,30)>today?plus(person.ll,30):today} close={close}/>}
    {edit?.type==='extra'&&<Booking kind="Extra" person={p} close={close}/>}
    {edit&&!['book','extra'].includes(edit.type)&&<Modal close={close} title={person.name} onSave={f=>{
      if(edit.type==='result'&&(ahead(s.bookings[edit.test])+s.bookings[edit.test].len>0||s.fleet[s.bookings[edit.test].v].down))return 'Record the result after a completed test with an available car.'
      const label={issue:'LL issued',result:f.result==='Pass'?'Passed':'Retest',dl:'DL issued',review:'Review received'}[edit.type]
      return change(person.name+' · '+label,u=>{
        const a=u.people[p]
        if(edit.type==='issue')a.ll=f.ll
        if(edit.type==='result'){
          const b=u.bookings[edit.test]
          b.done=true
          a.attempts.push({day:b.day,result:f.result})
        }
        if(edit.type==='review')a.review=f.review
        else a.stage=label
        a.history.unshift(label)
      },['owner','office',...(p===0?['learner']:[])])
    }}>
      {edit.type==='issue'&&<Field label="Learner’s licence issue date" name="ll" type="date" required max={today} defaultValue={person.ll||today}/>}
      {edit.type==='result'&&<Field label="Test result" name="result" options={['Pass','Fail']}/>}
      {edit.type==='dl'&&<p>Mark driving licence issued?</p>}
      {edit.type==='review'&&<><label>Course review<textarea required name="review"/></label><p>Next course · Refresher</p></>}
    </Modal>}
  </>
}
