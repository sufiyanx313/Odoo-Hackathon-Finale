// Node.js + pg. All times must include an explicit UTC offset.
// Pass [fromInclusive,toExclusive] to each report.
module.exports = {
 available: `SELECT i.id instructor_id,v.id vehicle_id,v.label
 FROM instructors i JOIN users u ON u.id=i.user_id CROSS JOIN vehicles v
 WHERE u.active AND v.active AND v.vehicle_type=$3 AND (v.dual_control OR $3='scooter')
 AND i.qualification IN ('both',$3) AND (NOT $4::boolean OR i.gender='female')
 AND EXISTS(SELECT FROM shifts WHERE instructor_id=i.id AND starts_at<=$1 AND ends_at>=$2)
 AND NOT EXISTS(SELECT FROM slots WHERE status<>'cancelled' AND (instructor_id=i.id OR vehicle_id=v.id OR learner_id=$5)
 AND starts_at<$2 AND ends_at>$1) ORDER BY i.id,v.id`,
 book: `INSERT INTO slots(kind,learner_id,enrollment_id,enquiry_id,instructor_id,vehicle_id,starts_at,ends_at,pickup_address)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
 move: `UPDATE slots SET starts_at=$3,ends_at=$4,instructor_id=$5,vehicle_id=$6
 WHERE id=$1 AND learner_id=$2 AND status='booked' AND starts_at>=now()+interval '3 hours' RETURNING *`,
 cancel: `UPDATE slots SET status='cancelled' WHERE id=$1 AND learner_id=$2 AND status='booked' AND starts_at>now() RETURNING *`,
 complete: `UPDATE slots SET status='completed', taught_minutes=$3, remarks=$4
 WHERE id=$1 AND instructor_id=$2 AND status='booked' AND ends_at<=now() AND kind NOT IN ('leave','rto') RETURNING *`,
 progress: `SELECT s.starts_at,s.instructor_id,s.remarks,n.skill,n.score,n.notes
 FROM slots s LEFT JOIN skill_notes n ON n.slot_id=s.id WHERE s.learner_id=$1 AND s.status='completed'
 ORDER BY s.starts_at DESC`,
 payment: 'SELECT take_payment($1,$2,$3,$4,$5) payment_id',
 dues: `SELECT e.learner_id,b.bill_no,b.due_on,b.total,b.paid,b.outstanding FROM bills b
 JOIN enrollments e ON e.id=b.enrollment_id WHERE outstanding>0 ORDER BY b.due_on`,
 billed: `SELECT c.name,t.category,sum(t.base) base,sum(t.gst) tax FROM invoice_items t
 JOIN invoices b ON b.id=t.invoice_id JOIN enrollments e ON e.id=b.enrollment_id JOIN courses c ON c.id=e.course_id
 WHERE b.issued_at >= $1 AND b.issued_at < $2 GROUP BY c.name,t.category`,
 receipts: `SELECT c.name,p.method,sum(p.amount) collected_including_tax_and_govt FROM payments p
 JOIN invoices b ON b.id=p.invoice_id JOIN enrollments e ON e.id=b.enrollment_id JOIN courses c ON c.id=e.course_id
 WHERE p.paid_at >= $1 AND p.paid_at < $2 GROUP BY c.name,p.method`,
 fleet: `SELECT v.label,coalesce(sum(f.amount),0) logged_cost,
 count(f.id) FILTER(WHERE f.kind='breakdown') breakdowns FROM vehicles v LEFT JOIN vehicle_events f ON f.vehicle_id=v.id
 AND f.occurred_at >= $1 AND f.occurred_at < $2 GROUP BY v.id ORDER BY breakdowns DESC`,
 payroll: `SELECT instructor_id,sum(taught_minutes) minutes,sum(payable) payable FROM instructor_dues WHERE starts_at >= $1 AND starts_at < $2 GROUP BY instructor_id`,
 conversion: `SELECT q.source,count(*) enquiries,count(e.id) joined,
 round(100.0*count(e.id)/count(*),2) conversion_pct FROM enquiries q LEFT JOIN enrollments e ON e.enquiry_id=q.id
 WHERE q.created_at >= $1 AND q.created_at < $2 GROUP BY q.source`,
 firstPass: `WITH first_test AS (SELECT DISTINCT ON(enrollment_id) enrollment_id,starts_at,result FROM slots
 WHERE kind='rto' AND status='completed' ORDER BY enrollment_id,starts_at,id)
 SELECT count(*) first_tests, count(*) FILTER(WHERE result='pass') passed,
 round(100.0*count(*) FILTER(WHERE result='pass')/nullif(count(*),0),2) pct FROM first_test WHERE starts_at >= $1 AND starts_at < $2`
};
