// Observations are separated from targets. An unavailable measurement stays null.
const sql = `
WITH today AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS d),
course AS (
  SELECT c.* FROM courses c WHERE active AND vehicle_type='car' AND included>0
  ORDER BY (SELECT count(*) FROM enquiries WHERE course_id=c.id AND created_at>=now()-interval '30 days') DESC,c.id LIMIT 1
), recent AS (
  SELECT e.id,e.lost_at,en.id AS joined FROM enquiries e LEFT JOIN enrollments en ON en.enquiry_id=e.id
  WHERE e.course_id=(SELECT id FROM course) AND e.created_at>=now()-interval '30 days'
), grid AS (
  SELECT t AS start_at,t+make_interval(mins=>c.minutes) AS end_at
  FROM today,course c,generate_series(1,30) day_no,
  LATERAL generate_series((d+day_no+time '06:00') AT TIME ZONE 'Asia/Kolkata',
     (d+day_no+time '20:00') AT TIME ZONE 'Asia/Kolkata'-make_interval(mins=>c.minutes),
     make_interval(mins=>c.minutes)) t
), capacity AS (
  SELECT g.start_at,least(
    (SELECT count(*) FROM shifts sh JOIN instructors i ON sh.instructor_id=i.id JOIN users u ON u.id=i.user_id
     WHERE u.active AND i.qualification IN ('both','car') AND sh.starts_at<=g.start_at AND sh.ends_at>=g.end_at
     AND NOT EXISTS (SELECT FROM slots s WHERE s.instructor_id=i.id AND s.status<>'cancelled'
        AND s.starts_at<g.end_at AND s.ends_at>g.start_at)),
    (SELECT count(*) FROM vehicles v WHERE v.active AND v.dual_control AND v.vehicle_type='car'
     AND NOT EXISTS (SELECT FROM slots s WHERE s.vehicle_id=v.id AND s.status<>'cancelled'
        AND s.starts_at<g.end_at AND s.ends_at>g.start_at))) AS free
  FROM grid g
), crew AS (
  SELECT i.id,u.full_name AS name,i.hourly_rate AS rate,
    (SELECT count(*) FROM slots s WHERE s.instructor_id=i.id AND s.status='booked'
     AND s.kind IN ('lesson','trial','refresher','extra') AND s.starts_at>=w.a AND s.ends_at<=w.b) AS lessons
  FROM instructors i JOIN users u ON u.id=i.user_id CROSS JOIN today
  CROSS JOIN LATERAL (SELECT (d+1+time '06:00') AT TIME ZONE 'Asia/Kolkata' a,
    (d+1+time '12:00') AT TIME ZONE 'Asia/Kolkata' b) w
  WHERE u.active AND i.qualification IN ('car','both')
    AND EXISTS (SELECT FROM shifts sh WHERE sh.instructor_id=i.id AND sh.starts_at<=w.a AND sh.ends_at>=w.b)
    AND NOT EXISTS (SELECT FROM slots s WHERE s.instructor_id=i.id AND s.kind='leave'
     AND s.status<>'cancelled' AND s.starts_at<w.b AND s.ends_at>w.a)
), costs AS (
  SELECT v.id,v.label,coalesce(sum(e.amount) FILTER(WHERE e.kind='fuel'),0) fuel,
    coalesce(sum(e.amount) FILTER(WHERE e.kind IN ('repair','service')),0) repair,
    (SELECT sum(taught_minutes)/60.0 FROM slots WHERE vehicle_id=v.id AND status='completed'
      AND ends_at>=now()-interval '30 days') hours
  FROM vehicles v JOIN vehicle_events e ON v.id=e.vehicle_id WHERE e.occurred_at>=now()-interval '30 days'
    AND e.kind IN ('fuel','repair','service') GROUP BY v.id ORDER BY sum(e.amount) DESC LIMIT 1
), skills AS (
  SELECT DISTINCT ON(s.learner_id,n.skill) s.learner_id,n.skill,n.score FROM skill_notes n
    JOIN slots s ON s.id=n.slot_id WHERE s.status='completed' ORDER BY s.learner_id,n.skill,s.ends_at DESC
)
SELECT c.name,c.price,c.minutes,c.included,c.extra_price,c.rto_support,
  (SELECT count(*) FROM enquiries WHERE course_id=c.id AND created_at>=now()-interval '60 days'
    AND created_at<now()-interval '30 days') previous,
  (SELECT count(*) FROM recent) leads,(SELECT count(joined) FROM recent) converted,
  (SELECT count(*) FROM recent WHERE joined IS NULL AND lost_at IS NULL) waiting,
  (SELECT count(*) FROM enrollments WHERE course_id=c.id AND joined_at>=now()-interval '30 days') enrolled,
  (SELECT sum(free) FROM capacity) available,
  (SELECT sum(outstanding) FROM bills) dues,
  (SELECT count(*) FROM unbilled_lessons WHERE kind='extra') extras,
  (SELECT avg(price) FROM unbilled_lessons WHERE kind='extra') charge,
  (SELECT avg(hourly_rate) FROM instructors i JOIN users u ON u.id=i.user_id WHERE u.active AND qualification IN ('car','both')) rate,
  (SELECT json_agg(crew ORDER BY lessons DESC,id) FROM crew) crew,
  (SELECT row_to_json(costs) FROM costs) vehicle,
  (SELECT json_object_agg(skill,score) FROM (SELECT skill,round(avg(score)) score FROM skills GROUP BY skill) a) scores,
  (SELECT round(avg(remaining)) FROM course_balance b JOIN enrollments en ON en.id=b.enrollment_id WHERE en.status='active' AND b.remaining>0) remaining
FROM course c`
const rounded = v=>v==null?null:Math.round(Number(v))
function derive(x){
  if(!x)return {}
  const fee=rounded(x.price),lessons=x.included,demand=+x.waiting,slots=+x.available
  const leads=+x.leads,rate=leads?Math.round(100*x.converted/leads):null
  const count=+x.enrolled,places=Math.floor(slots/lessons)
  const source=x.name+' · Last 30 days'
  const result={}
  function suggest(key,values,basis,labels={}){
    result[key]={values,basis,labels}
  }
  suggest('capacity',{fee,lessons,demand,slots},source+'. Open enquiries and non-overlapping car and instructor windows in the next 30 days. Estimate before learner preferences and travel.')
  const extra=Math.min(demand,places,Math.ceil(leads*.05))
  const target=leads?Math.ceil(100*(Number(x.converted)+extra)/leads):null
  suggest('conversion',{fee,leads,rate,target,places},source+'. Target limited by open enquiries and available places. Rates rounded to whole percentages.')
  result.conversion.counts={current:+x.converted,requested:+x.converted+extra}
  const hold=fee>x.market?.high || !count || leads<Number(x.previous)
  const proposed=hold?fee:Math.round(fee*1.05)
  suggest('pricing',{fee,count,proposed,expected:count,capacity:places},source+(hold?'. Hold the current fee while checking demand and competing packages.':'. Test a 5% increase at unchanged demand against available capacity.'))
  suggest('leakage',{unbilled:+x.extras,charge:rounded(x.charge??x.extra_price),dues:rounded(x.dues??0),recovery:100},
    'Outstanding invoices and unbilled extras across the school. Full recovery is an upper bound. Values rounded to rupees.')
  const gap=Math.max(0,demand-places)
  suggest('hiring',{demand:gap,places:gap,fee,pay:x.rate==null?null:Math.round(x.rate*gap*lessons*x.minutes/60),other:0},
    source+'. Assume one instructor can cover the shortfall at the mean car teaching rate, with no overhead. Check car availability.')
  const v=x.vehicle
  suggest('fleet',{fuel:rounded(v?.fuel),repair:rounded(v?.repair),hours:rounded(v?.hours)||null,
    newFuel:v?Math.round(v.fuel*.9):null,newRepair:rounded(v?.repair),finance:0},
    v?v.label+' · Highest recorded fuel and maintenance spend in 30 days. Test 10% less fuel spend with unchanged maintenance and no financing.':'No recent fuel or maintenance costs.')
  const scores=x.scores||{}
  const third=scores['Hill start']??scores['Hill starts']
  suggest('skills',{remaining:rounded(x.remaining),parking:scores['Reverse parking']??null,hill:third??scores.Balance??null,steering:scores.Steering??null,goal:4},
    'School averages of latest recorded skill scores and remaining lessons, rounded. Target 4 of 5.',third==null&&scores.Balance!=null?{hill:'Balance'}:{})
  const crew=x.crew||[],a=crew[0],b=crew.length>1?crew.at(-1):null
  suggest('workload',{a:a?.lessons??null,b:b?.lessons??null,first:rounded(a?.rate),second:rounded(b?.rate)},
    'Tomorrow’s busiest and lightest full morning shifts. The simulation repacks counts into 45-minute slots. It cannot change bookings.',
    {a:a?.name||'Instructor A',b:b?.name||'Instructor B'})
  result.context={course:x.name,fee,leads,converted:+x.converted,previous:+x.previous,waiting:demand,market:x.market}
  return result
}
module.exports=async rows=>{
  const [school]=await rows(sql)
  if(school)school.market=await require('./market.cjs')(school.rto_support)
  return derive(school)
}
module.exports.derive=derive
