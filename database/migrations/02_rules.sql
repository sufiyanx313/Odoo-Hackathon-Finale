BEGIN;
CREATE VIEW course_balance AS
SELECT e.id enrollment_id,e.learner_id,c.included,
 count(s.id) FILTER(WHERE s.status='completed') AS completed,
 count(s.id) FILTER(WHERE s.late) AS late_cancelled,
 count(s.id) FILTER(WHERE s.status='booked') AS reserved,
 c.included-count(s.id) FILTER(WHERE s.status='completed' OR s.late) AS remaining,
 c.included-count(s.id) FILTER(WHERE s.status<>'cancelled' OR s.late) AS bookable
FROM enrollments e JOIN courses c ON c.id=e.course_id
LEFT JOIN slots s ON s.enrollment_id=e.id AND s.kind='lesson'
GROUP BY e.id,c.id;

CREATE FUNCTION check_slot() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c courses%ROWTYPE; l learners%ROWTYPE; v vehicles%ROWTYPE; i instructors%ROWTYPE;
 a timestamp:=NEW.starts_at AT TIME ZONE 'Asia/Kolkata'; b timestamp:=NEW.ends_at AT TIME ZONE 'Asia/Kolkata';
 used int; typ text; dur int;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.status<>'booked' OR (OLD.kind,OLD.enrollment_id,OLD.learner_id,OLD.enquiry_id) IS DISTINCT FROM
  (NEW.kind,NEW.enrollment_id,NEW.learner_id,NEW.enquiry_id) THEN RAISE EXCEPTION 'immutable slot'; END IF;
  IF NEW.status='cancelled' AND (NEW.starts_at,NEW.ends_at) IS DISTINCT FROM (OLD.starts_at,OLD.ends_at) THEN RAISE EXCEPTION 'cannot move and cancel'; END IF;
 END IF;
 IF NEW.status='cancelled' THEN NEW.cancelled_at:=clock_timestamp(); RETURN NEW; END IF;
 IF NEW.kind IN ('leave','garage') THEN RETURN NEW; END IF;
 IF a::date<>b::date OR a::time<time '06:00' OR b::time>time '20:00' THEN RAISE EXCEPTION 'outside school hours'; END IF;
 SELECT * INTO STRICT l FROM learners WHERE id=NEW.learner_id;
 IF NEW.kind='trial' THEN
  SELECT vehicle_type INTO STRICT typ FROM enquiries WHERE id=NEW.enquiry_id;
  dur:=CASE WHEN typ='car' THEN 45 ELSE 30 END;
 ELSE
  PERFORM 1 FROM enrollments WHERE id=NEW.enrollment_id FOR UPDATE;
  SELECT courses.* INTO STRICT c FROM courses JOIN enrollments e ON e.course_id=courses.id
  WHERE e.id=NEW.enrollment_id AND e.status<>'cancelled' AND (e.status='active' OR NEW.kind IN ('extra','rto'));
  typ:=c.vehicle_type;
  IF NEW.kind IN ('lesson','extra','refresher') THEN dur:=c.minutes; END IF;
  IF NEW.kind='refresher' AND (c.included<>0 OR l.licence_type<>'permanent') THEN RAISE EXCEPTION 'licence holder required'; END IF;
  IF NEW.kind IN ('lesson','simulator','extra') THEN
   SELECT count(*) INTO used FROM slots WHERE enrollment_id=NEW.enrollment_id AND id<>NEW.id
    AND kind=CASE WHEN NEW.kind='simulator' THEN 'simulator' ELSE 'lesson' END
    AND (status='completed' OR late OR (status='booked' AND NEW.kind<>'extra'));
   IF NEW.kind='lesson' AND used>=c.included THEN RAISE EXCEPTION 'lesson quota full'; END IF;
   IF NEW.kind='simulator' AND used>=c.simulators THEN RAISE EXCEPTION 'simulator quota full'; END IF;
   IF NEW.kind='extra' AND (c.extra_price IS NULL OR (used<c.included AND NOT EXISTS
    (SELECT FROM slots WHERE enrollment_id=NEW.enrollment_id AND result='fail'))) THEN RAISE EXCEPTION 'extra not eligible'; END IF;
  END IF;
  IF NEW.kind='rto' THEN
   IF NOT EXISTS(SELECT FROM licence_cases WHERE enrollment_id=NEW.enrollment_id AND a::date>=eligible_on AND a::date<expires_on)
   THEN RAISE EXCEPTION 'outside LL window'; END IF;
   IF NOT EXISTS(SELECT FROM slots WHERE enrollment_id=NEW.enrollment_id AND vehicle_id=NEW.vehicle_id
    AND status='completed' AND kind IN ('lesson','extra') AND ends_at<=NEW.starts_at) THEN RAISE EXCEPTION 'use practice vehicle'; END IF;
  END IF;
 END IF;
 IF dur IS NOT NULL AND b-a<>dur*interval '1 minute' THEN RAISE EXCEPTION 'wrong duration'; END IF;
 IF NEW.vehicle_id IS NOT NULL THEN
  SELECT * INTO STRICT v FROM vehicles WHERE id=NEW.vehicle_id;
  IF NOT v.active OR v.vehicle_type<>typ OR (typ='car' AND NOT v.dual_control) THEN RAISE EXCEPTION 'invalid vehicle'; END IF;
 END IF;
 IF NEW.instructor_id IS NOT NULL THEN
  SELECT * INTO STRICT i FROM instructors WHERE id=NEW.instructor_id;
  IF i.qualification NOT IN (typ,'both') OR (l.wants_woman AND i.gender IS DISTINCT FROM 'female')
   OR NOT EXISTS(SELECT FROM users WHERE id=i.user_id AND active)
   OR NOT EXISTS(SELECT FROM shifts WHERE instructor_id=i.id AND starts_at<=NEW.starts_at AND ends_at>=NEW.ends_at)
  THEN RAISE EXCEPTION 'instructor not available'; END IF;
  IF NEW.status='completed' THEN NEW.pay_rate:=i.hourly_rate; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER slot_guard BEFORE INSERT OR UPDATE ON slots FOR EACH ROW EXECUTE FUNCTION check_slot();

CREATE VIEW bills AS
SELECT i.*,x.school,x.government,x.tax,x.total,p.paid,x.total-p.paid AS outstanding FROM invoices i
CROSS JOIN LATERAL (SELECT coalesce(sum(base) FILTER(WHERE category<>'government'),0) school,
 coalesce(sum(base) FILTER(WHERE category='government'),0) government,
 coalesce(sum(gst),0) tax,coalesce(sum(base+gst),0) total FROM invoice_items WHERE invoice_id=i.id) x
CROSS JOIN LATERAL (SELECT coalesce(sum(amount),0) paid FROM payments WHERE invoice_id=i.id) p;
CREATE FUNCTION take_payment(bill int,amt numeric,mode text,token text,staff int) RETURNS int LANGUAGE plpgsql AS $$
DECLARE old_payment payments%ROWTYPE; pid int;
BEGIN
 PERFORM 1 FROM invoices WHERE id=bill FOR UPDATE;
 SELECT * INTO old_payment FROM payments WHERE request_key=token;
 IF FOUND THEN
  IF (old_payment.invoice_id,old_payment.amount,old_payment.method) IS DISTINCT FROM (bill,amt,mode) THEN RAISE EXCEPTION 'key reused'; END IF;
  RETURN old_payment.id;
 END IF;
 IF amt> (SELECT outstanding FROM bills WHERE id=bill) THEN RAISE EXCEPTION 'overpayment'; END IF;
 INSERT INTO payments(invoice_id,amount,method,request_key,received_by) VALUES(bill,amt,mode,token,staff) RETURNING id INTO pid;
 RETURN pid;
END $$;
CREATE VIEW quiz_scores AS SELECT a.id,a.learner_id,a.taken_at,a.threshold,
 count(*) total,count(*) FILTER(WHERE b.selected_index=q.correct_index) correct,
 count(*) FILTER(WHERE b.selected_index=q.correct_index)*100>=a.threshold*count(*) ready
 FROM attempts a JOIN answers b ON a.id=b.attempt_id JOIN questions q ON q.id=b.question_id GROUP BY a.id;
CREATE VIEW fine_trace AS SELECT f.id event_id,f.vehicle_id,f.occurred_at,d.slot_id,d.learner_id,d.staff_id
 FROM vehicle_events f LEFT JOIN driving_log d ON d.vehicle_id=f.vehicle_id AND f.occurred_at>=d.started_at AND f.occurred_at<d.ended_at
 WHERE f.kind='fine';
CREATE VIEW licence_tracker AS SELECT lc.*,e.learner_id,
 expires_on-(now() AT TIME ZONE 'Asia/Kolkata')::date days_left,
 (SELECT min(starts_at) FROM slots WHERE enrollment_id=e.id AND kind='rto' AND status='booked') next_test
 FROM licence_cases lc JOIN enrollments e ON e.id=lc.enrollment_id;
INSERT INTO courses(name,vehicle_type,price,included,minutes,extra_price,simulators,theory,pickup,rto_support) VALUES
('Two-Wheeler','scooter',3500,10,30,450,0,'Road signs',false,false),
('Car Learner','car',7500,20,45,450,4,'Theory classes',true,false),
('Car + Licence','car',10500,20,45,450,4,'Theory classes',true,true),
('Refresher','car',700,0,60,NULL,0,NULL,false,false);
COMMIT;
