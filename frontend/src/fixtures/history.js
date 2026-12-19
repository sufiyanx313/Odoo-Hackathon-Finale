export const seed = [
  ['Vehicle reassigned','System','Slot','51','Car 12 reported unavailable','Vehicle','12','08'],
  ['Breakdown reported','Office','Vehicle','12','Inspection required','Status','Active','In service bay'],
  ['Leave approved','Owner','Instructor','06','Cover confirmed','Status','Requested','Approved'],
  ['Lesson completed','Instructor','Slot','49','Road lesson completed','Minutes','—','45'],
  ['Payment recorded','Office','Invoice','218','Instalment received','Balance','₹7,500','₹3,750'],
  ['Trial booked','Office','Slot','47','Enquiry converted','Status','Open','Booked'],
].map(([action,actor,entity,id,reason,field,before,after],i)=>({
  action,actor,entity,id,reason,field,before,after,date:'2030-01-09',time:(16-i)+':15',request:'RQ-'+(190-i)
}))

export function recordDecision(move,action,reason,count) {
  const approved = action==='approve'
  const decision = 'D-'+(200+count)
  const base = {decision,reason,actor:'Owner',date:'2030-01-09',time:'17:21',request:'RQ-'+(200+count),rule:move.ruleVersion,
    snapshot:move.snapshotVersion, evidence:move.reason, delta:move.deltaPaise, slot:move.slotId}
  const event = {...base,entity:'Decision', id:decision, action:approved?'Move approved':'Move declined',
    field:'Decision', before:'Pending', after:approved?'Approved':'Declined'}
  return approved ? [event,{...base,entity:'Slot',id:String(move.slotId),action:'Instructor reassigned',
    field:'Instructor',before:'Instructor '+move.fromId,after:'Instructor '+move.toId}] : [event]
}
