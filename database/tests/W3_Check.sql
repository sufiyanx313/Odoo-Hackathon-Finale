SELECT current_user, current_database(), count(*) AS active_courses
FROM public.courses WHERE active;

WITH openings AS (
 SELECT e.id AS enquiry_id,e.learner_id,e.vehicle_type,coalesce(l.wants_woman,false) AS wants_woman,
 CASE e.vehicle_type WHEN 'car' THEN interval '45 minutes' ELSE interval '30 minutes' END AS duration
 FROM public.enquiries e JOIN public.learners l ON l.id=e.learner_id
 WHERE e.lost_at IS NULL
 AND NOT EXISTS (SELECT FROM public.enrollments WHERE enquiry_id=e.id)
 AND NOT EXISTS (SELECT FROM public.slots WHERE enquiry_id=e.id AND status<>'cancelled')
), candidates AS (
 SELECT o.*,i.id instructor_id,v.id vehicle_id,t.start_at,t.start_at+o.duration end_at
 FROM openings o
 JOIN public.instructors i ON i.qualification IN ('both',o.vehicle_type)
 AND (NOT o.wants_woman OR i.gender='female')
 JOIN public.users u ON u.id=i.user_id AND u.active
 JOIN public.shifts h ON h.instructor_id=i.id
 JOIN public.vehicles v ON v.active AND v.vehicle_type=o.vehicle_type
 AND (v.dual_control OR o.vehicle_type='scooter')
 CROSS JOIN LATERAL generate_series(h.starts_at,h.ends_at-o.duration,interval '15 minutes') t(start_at)
 WHERE h.ends_at>now() AND h.starts_at<now()+interval '14 days'
 AND t.start_at>now() AND t.start_at<now()+interval '14 days'
 AND (t.start_at AT TIME ZONE 'Asia/Kolkata')::time>=time '06:00'
 AND (t.start_at AT TIME ZONE 'Asia/Kolkata')::time+o.duration<=time '20:00'
 AND (t.start_at AT TIME ZONE 'Asia/Kolkata')::date=((t.start_at+o.duration) AT TIME ZONE 'Asia/Kolkata')::date
 AND NOT EXISTS (SELECT FROM public.slots s WHERE s.status<>'cancelled'
 AND (s.instructor_id=i.id OR s.vehicle_id=v.id OR s.learner_id=o.learner_id)
 AND s.starts_at<t.start_at+o.duration AND s.ends_at>t.start_at)
), car AS (
 SELECT * FROM candidates WHERE vehicle_type='car' ORDER BY start_at,enquiry_id,instructor_id,vehicle_id LIMIT 1
), scooter AS (
 SELECT * FROM candidates s WHERE vehicle_type='scooter'
 AND NOT EXISTS (SELECT FROM car c WHERE (c.instructor_id=s.instructor_id OR c.learner_id=s.learner_id)
 AND c.start_at<s.end_at AND c.end_at>s.start_at)
 ORDER BY start_at,enquiry_id,instructor_id,vehicle_id LIMIT 1
)
SELECT vehicle_type,enquiry_id, start_at AT TIME ZONE 'Asia/Kolkata' AS start_ist,
 end_at AT TIME ZONE 'Asia/Kolkata' AS end_ist,instructor_id,vehicle_id,wants_woman
FROM (SELECT * FROM car UNION ALL SELECT * FROM scooter) x;

SELECT (SELECT count(*) FROM public.enquiries WHERE lost_at IS NULL) AS non_lost_enquiries,
 (SELECT count(*) FROM public.instructors) AS instructors,
 (SELECT count(*) FROM public.shifts WHERE ends_at>now()) AS future_or_current_shifts,
 (SELECT count(*) FROM public.vehicles WHERE active) AS active_vehicles;
