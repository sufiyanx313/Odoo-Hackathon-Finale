export const today='2030-01-09'
export const now=480
export const money=n=>'₹'+n.toLocaleString('en-IN',{maximumFractionDigits:2})
export const courses={
  'Car Learner':[7500,20,45,'Pickup, theory and four simulator sessions'],
  'Two-Wheeler':[3500,10,30,'Scooter training and road signs'],
  'Car + Licence':[10500,20,45,'Car training, RTO paperwork and test car'],
  'Refresher':[700,1,60,'Per session for permanent licence holders']
}
export const instructors=[
  {name:'Aarav Shah',rate:240,vehicle:'Car'},
  {name:'Kabir Mehta',rate:200,vehicle:'Car'},
  {name:'Nisha Rao',rate:210,vehicle:'Scooter',woman:true},
  {name:'Riya Desai',rate:230,vehicle:'Car',woman:true}
]
export const time=t=>+t.slice(0,2)*60 + +t.slice(3)
export const fmt=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
export const duration=p=>courses[p.course][2]
export const quota=p=>courses[p.course][1]
export const vehicleType=p=>p.course==='Two-Wheeler'?'Scooter':'Car'
export const date=d=>new Date(d+'T00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
export function plus(d,days){
  const dt=new Date(d)
  dt.setUTCDate(dt.getUTCDate()+days)
  return dt.toISOString().slice(0,10)
}
export function expiry(d){
  const dt=new Date(d)
  dt.setUTCMonth(dt.getUTCMonth()+6)
  if(dt.getUTCDate()!==new Date(d).getUTCDate())dt.setUTCDate(0)
  return dt.toISOString().slice(0,10)
}
export function person(name,course){
  return {name,course,count:0,due:courses[course][0],billed:courses[course][0],government:0,
    stage:'Documents',scores:[],attempts:[],history:['Enrolled in '+course],practice:[],joined:today}
}
export function initial(){
  const people=[['Priya Joshi','Car + Licence',12,5250,2],['Yash Mehta','Car Learner',7,0,4],['Meera Rao','Two-Wheeler',6,1750,3],['Arjun Shah','Car Learner',15,3750,4],['Sana Khan','Car + Licence',18,0,5],['Kunal Patil','Two-Wheeler',3,0,2]]
    .map(([name,course,count,due,skill],i)=>({...person(name,course),count,due,joined:'2029-12-01',phone:'900000000'+i,
      stage:'LL issued',ll:i===4?'2029-07-27':'2029-12-03',scores:[skill,3,4],practice:[[0,1,2,0,1,2][i]],history:['Enrolled in '+course,'Learner’s licence issued',count+' lessons completed']}))
  const leads=[['Neel Patil','Car Learner','Call'],['Sara Ali','Two-Wheeler','Walk-in'],['Rohan Shah','Car + Licence','WhatsApp']].map(([name,course,source],i)=>({name,course,source,phone:'800000000'+i,status:'Follow up',due:today}))
  const fleet=[['Car 03','Service',3,9300],['Car 08','Insurance',17,11400],['Scooter 02','PUC',9,2400],['Car 05','Service',19,6200],['Scooter 04','Service',14,1500]]
    .map(([name,paper,days,cost])=>({name,paper,due:plus(today,days),cost,down:false,events:[]}))
  const bookings=[['07:00',0,0,0],['07:00',1,1,1],['08:30',2,2,2],['09:00',3,0,0],['10:00',4,1,1],['11:30',5,2,2],['14:00',0,0,0]]
    .map(([start,p,t,v])=>({start,p,t,v,day:today,len:duration(people[p]),kind:'Lesson'}))
  people[4].stage='Test booked'
  for(const v of fleet)v.events.push({kind:'Fuel',day:plus(today,-1),cost:v.cost})
  bookings.push({start:'10:30',p:4,t:1,v:1,day:plus(today,-1),len:45,kind:'RTO'})
  return {people,leads,fleet,bookings,leave:[],payments:people.map((p,i)=>({p:i,amount:p.billed-p.due,day:today,method:['UPI','Card','Cash'][i%3]})),
    alerts:[{to:['learner','instructor'],message:'Priya Joshi · Car 03 at 14:00 today'},{to:['office','owner'],message:'Three enquiries need a follow-up today.'},{to:['fleet','owner'],message:'Car 03 is due for service on 12 Jan.'}],log:[]}
}
export const active=b=>!b.cancelled&&!b.done
export const bookable=(s,p)=>Math.max(0,quota(s.people[p])-s.people[p].count-s.bookings.filter(b=>b.p===p&&active(b)&&b.kind==='Lesson').length)
export const ahead=b=>Math.round((Date.parse(b.day)-Date.parse(today))/86400000)*1440+time(b.start)-now
export const overlaps=(a,b)=>a.day===b.day&&time(a.start)<time(b.start)+b.len&&time(b.start)<time(a.start)+a.len
export function conflict(s,b,skip=-1){
  const {t,v,p,day,start,len}=b
  const who=p==null?s.leads[b.lead]:s.people[p]
  const type=vehicleType(who)
  if(time(start)<360||time(start)+len>1200)return 'Outside school hours.'
  if(time(start)<840&&time(start)+len>720)return 'Choose a time inside one shift.'
  if(instructors[t].vehicle!==type||s.fleet[v].down||!s.fleet[v].name.startsWith(type))return 'Check the instructor and vehicle type.'
  if(who.woman&&!instructors[t].woman)return 'A woman instructor is required.'
  if(s.leave.some(l=>l.t===t&&l.day===day))return 'Instructor on leave.'
  if(s.bookings.some((other,i)=>i!==skip&&!other.cancelled&&overlaps(b,other)&&
    (other.t===t||other.v===v||(p!=null?other.p===p:other.lead===b.lead))))return 'The instructor, vehicle or learner is already booked.'
}
export function cover(s,index,field){
  const b=s.bookings[index]
  const alt=(field==='t'?instructors:s.fleet).findIndex((_,i)=>i!==b[field]&&
    (b.kind!=='RTO'||field!=='v'||s.people[b.p].practice.includes(i))&&!conflict(s,{...b,[field]:i},index))
  if(alt<0)return false
  b[field]=alt
  return true
}
export const subject=(s,b)=>(b.p==null?s.leads[b.lead]:s.people[b.p]).name
export const recipients=b=>['office','owner',...(b.p===0?['learner']:[]),...(b.t===0?['instructor']:[])]
