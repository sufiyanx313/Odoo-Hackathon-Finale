const {analyze}=require('../bion-engine/index.cjs')
module.exports=function register(read){
  const owner=['owner']
  read('/reports',owner,async(rows,user,params)=>{
    const days=[1,7,30].includes(+params.days)?+params.days:30
    const [summary]=await rows(`
      WITH period AS (SELECT (((now() AT TIME ZONE 'Asia/Kolkata')::date-($1::int-1))::timestamp AT TIME ZONE 'Asia/Kolkata') since),
      courses_paid AS (
        SELECT c.name,sum(p.amount) amount FROM payments p JOIN invoices i ON i.id=p.invoice_id
          JOIN enrollments e ON i.enrollment_id=e.id JOIN courses c ON c.id=e.course_id,period
          WHERE p.paid_at>=since AND p.paid_at<=now() GROUP BY c.name ORDER BY amount DESC
      ), fleet AS (
        SELECT v.label AS name,sum(ev.amount) amount FROM vehicles v JOIN vehicle_events ev ON ev.vehicle_id=v.id,period
        WHERE ev.occurred_at BETWEEN since AND now() GROUP BY v.label ORDER BY amount DESC
      ), intake AS (
        SELECT count(*) enquiries,count(en.id) converted FROM enquiries e LEFT JOIN enrollments en ON en.enquiry_id=e.id,period
        WHERE e.created_at BETWEEN since AND now()
      ), first_test AS (
        SELECT count(*) attempts,count(*) FILTER(WHERE result='pass') passed FROM rto_attempts,period
        WHERE starts_at BETWEEN since AND now() AND attempt_no=1
      )
      SELECT (SELECT json_agg(courses_paid) FROM courses_paid) courses,(SELECT json_agg(fleet) FROM fleet) fleet,
        intake.*,first_test.* FROM intake,first_test`,[days])
    return summary
  })
  read('/payroll',owner,rows=>rows(`
    SELECT u.full_name,sum(d.taught_minutes) minutes,sum(d.payable) total,
      coalesce(sum(d.payable) FILTER(WHERE d.paid_at IS NOT NULL),0) paid,
      coalesce(sum(d.payable) FILTER(WHERE d.paid_at IS NULL),0) due
    FROM instructor_dues d JOIN instructors i ON i.id=d.instructor_id JOIN users u ON u.id=i.user_id
    GROUP BY i.id,u.full_name ORDER BY due DESC`))
  read('/history',owner,rows=>rows(`
    SELECT id,created_at,actor_role,action,entity_type,entity_id,rule_version FROM audit_events
    ORDER BY created_at DESC,id DESC LIMIT 150`))
  read('/shift',owner,async(rows,user,{date})=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return null
    const window=[date+'T06:00:00+05:30',date+'T12:00:00+05:30']
    const records=await rows(`
      SELECT i.id,u.full_name,round(i.hourly_rate*100)::int rate,
        (SELECT json_agg(json_build_array(sh.starts_at,sh.ends_at)) FROM shifts sh WHERE sh.instructor_id=i.id
         AND sh.starts_at<$2 AND sh.ends_at>$1) shifts,
        (SELECT json_agg(json_build_object('id',s.id,'kind',s.kind,'start',s.starts_at,'end',s.ends_at,
          'status',s.status,'taughtMinutes',s.taught_minutes)) FROM slots s WHERE s.instructor_id=i.id
         AND s.starts_at<$2 AND s.ends_at>$1 AND s.status<>'cancelled') bookings
      FROM instructors i JOIN users u ON u.id=i.user_id
      WHERE u.active AND i.qualification IN ('car','both') ORDER BY i.id`,window)
    const instructors=[],slots=[]
    for(const person of records){
      const blocks=[],leave=[]
      for(const s of person.bookings||[]){
        if(s.kind==='leave')leave.push([s.start,s.end])
        else if(['garage','rto'].includes(s.kind))blocks.push([s.start,s.end])
        else if(s.status==='booked')slots.push({...s,teaching:true,instructorId:person.id})
        else blocks.push([s.start,s.end])
      }
      instructors.push({id:person.id,active:true,shifts:person.shifts||[],blocks,leave,ratePaise:person.rate})
    }
    const a=analyze({date,window,now:new Date().toISOString(),snapshotVersion:'read-only',vehicleType:'car',instructors,slots})
    return {threshold:a.threshold,rows:a.instructors.map((r,j)=>({...r,name:records[j].full_name}))
      .filter(r=>r.capacity||r.minutes).sort((a,b)=>b.bookedPercent-a.bookedPercent)}
  })
}
