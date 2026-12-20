// Small, read-only projections for screens without an ERP list endpoint.
// Keep writes in the transactional ERP routes.
const router = require('express').Router()
const pool = require('../db/db.cjs')
const requireAuth = require('../middleware/requireAuth')
const suggestions = require('./suggestions.cjs')

router.use(requireAuth)
const staff = ['office','owner']
function read(path,roles,fn) {
  router.get(path, async (req,res)=>{
    res.set('Cache-Control','private, no-store')
    if (!roles.includes(req.user.role)) return res.status(403).json({error:{message:'Access denied'}})
    try {
      const rows = async (sql,params=[]) => (await pool.query(sql,params)).rows
      res.json({data:await fn(rows,req.user,req.query)})
    } catch (err) {
      console.error('Workspace read failed',path,err.code || err.name)
      res.status(503).json({error:{message:'Could not load school records. Please retry.'}})
    }
  })
}
read('/enquiries',staff,rows=>rows(`
  SELECT e.id,e.learner_id,l.full_name AS learner_name,l.phone AS learner_phone,e.course_id,
    e.source,e.follow_up_at,e.created_at,e.vehicle_type,e.lost_at,en.id AS enrollment_id,
    EXISTS (SELECT 1 FROM slots s WHERE s.enquiry_id=e.id AND s.kind='trial' AND s.status<>'cancelled') AS trial
  FROM enquiries e JOIN learners l ON l.id=e.learner_id LEFT JOIN enrollments en ON en.enquiry_id=e.id
  ORDER BY e.created_at DESC LIMIT 500`))
read('/me',['learner','instructor'],async(rows,user)=>{
  if(user.role==='learner')return (await rows(`
    SELECT l.id AS learner_id,l.full_name,coalesce((
      SELECT json_agg(json_build_object('enrollment_id',e.id,'review_due',
        r.enrollment_id IS NOT NULL AND r.submitted_at IS NULL))
      FROM enrollments e JOIN licence_cases c ON c.enrollment_id=e.id
      LEFT JOIN reviews r ON r.enrollment_id=e.id WHERE e.learner_id=l.id
    ),'[]') AS licences FROM learners l WHERE l.user_id=$1`,[user.id]))[0] || null
  // Return only the caller's daily totals. No learner details or payroll amounts.
  return rows(`
    SELECT (s.starts_at AT TIME ZONE 'Asia/Kolkata')::date::text AS day,
      count(*) FILTER (WHERE s.status='completed')::int AS completed,
      coalesce(sum(s.taught_minutes) FILTER (WHERE s.status='completed'),0)::int AS minutes,
      count(*) FILTER (WHERE s.status='booked' AND s.ends_at<=now())::int AS pending,
      count(*) FILTER (WHERE s.status='booked' AND s.ends_at>now())::int AS upcoming
    FROM slots s JOIN instructors i ON i.id=s.instructor_id
    WHERE i.user_id=$1 AND s.status IN ('booked','completed')
      AND s.kind IN ('trial','lesson','extra','refresher','theory','simulator')
    GROUP BY 1 ORDER BY 1`,[user.id])
})
read('/agenda',[...staff,'learner'],(rows,user,{view,date})=>{
  if(view==='results' && staff.includes(user.role))return rows(`
    SELECT s.id,s.enrollment_id,s.ends_at,l.full_name AS learner_name,v.label AS vehicle
    FROM slots s JOIN learners l ON l.id=s.learner_id LEFT JOIN vehicles v ON v.id=s.vehicle_id
    WHERE s.kind='rto' AND s.status='booked' AND s.ends_at<=now()
    ORDER BY s.ends_at,s.id`)
  return rows(`
  SELECT s.id,s.learner_id,l.full_name AS learner_name,s.starts_at,s.ends_at,s.kind,s.enrollment_id,
    u.full_name AS instructor_name,v.label AS vehicle,s.pickup_type
  FROM slots s JOIN learners l ON l.id=s.learner_id
  LEFT JOIN instructors i ON i.id=s.instructor_id LEFT JOIN users u ON i.user_id=u.id
  LEFT JOIN vehicles v ON v.id=s.vehicle_id
  WHERE s.status='booked' AND s.ends_at>now() AND ($1::int IS NULL OR l.user_id=$1)
    AND ($2::text IS NULL OR (s.starts_at AT TIME ZONE 'Asia/Kolkata')::date::text=$2)
  ORDER BY s.starts_at LIMIT CASE WHEN $2::text IS NULL THEN 250 END`,[user.role==='learner'?user.id:null,date||null])
})
read('/instructors',staff,rows=>rows('SELECT i.id,u.full_name FROM instructors i JOIN users u ON u.id=i.user_id WHERE u.active ORDER BY u.full_name'))
read('/extras',staff,rows=>rows('SELECT b.slot_id,b.kind,b.price,l.full_name FROM unbilled_lessons b JOIN enrollments e ON e.id=b.enrollment_id JOIN learners l ON l.id=e.learner_id ORDER BY b.slot_id'))
read('/bills',[...staff,'learner'],(rows,user)=>rows(`
  SELECT b.id,b.bill_no,b.issued_at,b.due_on,b.school,b.tax,b.government,b.total,b.paid,b.outstanding,
    l.full_name,c.name AS course FROM bills b JOIN enrollments e ON e.id=b.enrollment_id
  JOIN learners l ON l.id=e.learner_id JOIN courses c ON c.id=e.course_id
  WHERE ($1::int IS NULL OR l.user_id=$1) ORDER BY b.issued_at DESC LIMIT 500`,[user.role==='learner'?user.id:null]))
read('/vehicles',['owner','fleet'],rows=>rows(`
  SELECT v.id,v.label,v.plate,v.vehicle_type,v.active,
    (SELECT count(*)::int FROM slots s WHERE s.vehicle_id=v.id AND s.status='booked' AND s.ends_at>now()) AS upcoming,
    (SELECT min(due_on)::text FROM vehicle_events WHERE vehicle_id=v.id AND resolved_at IS NULL) AS due,
    coalesce((SELECT json_agg(t) FROM (SELECT kind,occurred_at,amount,odometer,due_on::text
      FROM vehicle_events WHERE vehicle_id=v.id ORDER BY occurred_at DESC LIMIT 20) t),'[]') AS events
  FROM vehicles v ORDER BY v.label`))
read('/inbox',[...staff,'learner','parent','instructor','fleet'],(rows,user)=>rows(`
  SELECT id,kind,body,send_at FROM notifications WHERE recipient_id=$1 AND send_at<=now()
    AND status<>'cancelled' ORDER BY send_at DESC LIMIT 50`,[user.id]))
read('/practice',staff,(rows,user,{enrollment})=>/^\d{1,9}$/.test(enrollment)?rows(`
  SELECT DISTINCT v.id,v.label FROM slots s JOIN vehicles v ON v.id=s.vehicle_id
  WHERE s.enrollment_id=$1 AND s.status='completed' AND s.kind IN ('lesson','extra','refresher')
  AND v.vehicle_type='car' AND v.active ORDER BY v.label`,[enrollment]):[])
read('/summary',staff,async(rows,user)=>(await rows(`
  SELECT (SELECT count(*)::int FROM learners) learners,
    (SELECT count(*)::int FROM enrollments WHERE status='active') active,
    (SELECT count(*)::int FROM enquiries e WHERE e.lost_at IS NULL AND NOT EXISTS
      (SELECT FROM enrollments en WHERE en.enquiry_id=e.id)) open,
    (SELECT count(*)::int FROM slots WHERE status='booked' AND starts_at>now() AND learner_id IS NOT NULL AND
      (starts_at AT TIME ZONE 'Asia/Kolkata')::date=(now() AT TIME ZONE 'Asia/Kolkata')::date) upcoming,
    (SELECT coalesce(sum(outstanding),0) FROM bills) dues,
    (SELECT coalesce(sum(paid),0) FROM bills) collected,
    (SELECT json_agg(day ORDER BY day.d) FROM (
       SELECT d::date::text d, count(e.id)::int total FROM generate_series(
        (now() AT TIME ZONE 'Asia/Kolkata')::date-6,(now() AT TIME ZONE 'Asia/Kolkata')::date,'1 day') d
       LEFT JOIN enquiries e ON (e.created_at AT TIME ZONE 'Asia/Kolkata')::date=d::date GROUP BY d
    ) day) activity`))[0])
read('/suggestions',['owner'],suggestions)
require('./owner.cjs')(read)
router.post('/simulate',(req,res)=>{
  if(req.user.role!=='owner')return res.status(403).json({error:{message:'Owner access required'}})
  try{
    res.json({data:require('./scenario.cjs')(req.body)})
  }catch{
    res.status(422).json({error:{message:'Check the scenario inputs.'}})
  }
})
module.exports=router
