BEGIN;
SET LOCAL search_path=public,pg_catalog;
-- 01_schema.sql
-- FirstGear | run once in a fresh PostgreSQL database

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE TABLE users(
 id serial PRIMARY KEY, full_name text NOT NULL, phone text NOT NULL UNIQUE,
 email text, password_hash text, role text NOT NULL CHECK(role IN ('owner','office','instructor','learner','parent','fleet')),
 active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX users_email ON users(lower(email));
CREATE TABLE learners(
 id serial PRIMARY KEY, user_id int UNIQUE REFERENCES users, full_name text NOT NULL, phone text NOT NULL,
 dob date, address text, pickup_address text, preferred_time time, wants_woman boolean DEFAULT false,
 licence_type text NOT NULL DEFAULT 'none' CHECK(licence_type IN ('none','learner','permanent')), licence_ref text,
 created_at timestamptz DEFAULT now());
CREATE INDEX learner_phone ON learners(phone);
CREATE INDEX learner_name ON learners(lower(full_name) text_pattern_ops);
CREATE TABLE guardians(
 learner_id int REFERENCES learners, user_id int REFERENCES users, relation text, pays_fees boolean DEFAULT false,
 PRIMARY KEY(learner_id,user_id));
CREATE TABLE courses(
 id serial PRIMARY KEY, name text UNIQUE NOT NULL, vehicle_type text NOT NULL CHECK(vehicle_type IN ('car','scooter')),
 price numeric(12,2) NOT NULL CHECK(price>=0), included int NOT NULL CHECK(included>=0),
 minutes int NOT NULL CHECK(minutes>0), extra_price numeric(12,2) CHECK(extra_price>0),
 simulators int DEFAULT 0, theory text, pickup boolean DEFAULT false, rto_support boolean DEFAULT false, active boolean DEFAULT true);
CREATE TABLE enquiries(
 id serial PRIMARY KEY, learner_id int NOT NULL REFERENCES learners, course_id int REFERENCES courses,
 vehicle_type text NOT NULL CHECK(vehicle_type IN ('car','scooter')), source text NOT NULL CHECK(source IN ('call','walk_in','whatsapp')),
 contact_name text, contact_phone text, notes text, follow_up_at timestamptz, lost_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,learner_id));
CREATE INDEX followups ON enquiries(follow_up_at) WHERE lost_at IS NULL;
CREATE TABLE documents(
 id serial PRIMARY KEY, learner_id int NOT NULL REFERENCES learners, kind text NOT NULL,
 storage_key text UNIQUE NOT NULL, verified_by int REFERENCES users, uploaded_at timestamptz DEFAULT now());
CREATE TABLE enrollments(
 id serial PRIMARY KEY, learner_id int NOT NULL REFERENCES learners, course_id int NOT NULL REFERENCES courses,
 enquiry_id int UNIQUE, signed_form_key text, signed_at timestamptz,
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','cancelled')),
 joined_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,learner_id),
 FOREIGN KEY(enquiry_id,learner_id) REFERENCES enquiries(id,learner_id),
 CHECK((signed_at IS NULL)=(signed_form_key IS NULL)));
CREATE INDEX learner_history ON enrollments(learner_id,joined_at);
CREATE TABLE instructors(
 id serial PRIMARY KEY, user_id int NOT NULL UNIQUE REFERENCES users, gender text,
 qualification text NOT NULL CHECK(qualification IN ('car','scooter','both')),
 hourly_rate numeric(10,2) NOT NULL CHECK(hourly_rate>=0));
CREATE TABLE shifts(
 id serial PRIMARY KEY, instructor_id int NOT NULL REFERENCES instructors, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 CHECK(ends_at>starts_at), EXCLUDE USING gist(instructor_id WITH =,tstzrange(starts_at,ends_at,'[)') WITH &&));
CREATE TABLE vehicles(
 id serial PRIMARY KEY, plate text UNIQUE NOT NULL, label text UNIQUE NOT NULL,
 vehicle_type text NOT NULL CHECK(vehicle_type IN ('car','scooter')), dual_control boolean NOT NULL DEFAULT false,
 active boolean NOT NULL DEFAULT true, manager_id int REFERENCES users);
CREATE TABLE licence_cases(
 id serial PRIMARY KEY, enrollment_id int UNIQUE NOT NULL REFERENCES enrollments,
 stage text NOT NULL CHECK(stage IN ('documents','ll_applied','ll_test','ll_issued','test_booked','failed','passed','dl_issued')),
 application_ref text, ll_number text, ll_test_at timestamptz, ll_issued date,
 eligible_on date GENERATED ALWAYS AS (ll_issued+30) STORED,
 expires_on date GENERATED ALWAYS AS ((ll_issued+interval '6 months')::date) STORED, dl_number text);
CREATE TABLE slots(
 id serial PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('trial','lesson','extra','refresher','theory','simulator','rto','leave','garage')),
 learner_id int REFERENCES learners, enrollment_id int, enquiry_id int,
 instructor_id int REFERENCES instructors, vehicle_id int REFERENCES vehicles,
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, pickup_address text,
 status text NOT NULL DEFAULT 'booked' CHECK(status IN ('booked','completed','cancelled')),
 cancelled_at timestamptz, late boolean GENERATED ALWAYS AS (cancelled_at IS NOT NULL AND starts_at-cancelled_at<interval '3 hours') STORED,
 taught_minutes int CHECK(taught_minutes>=0), pay_rate numeric(10,2) CHECK(pay_rate>=0),
 result text CHECK(result IN ('pass','fail')), remarks text,
 FOREIGN KEY(enrollment_id,learner_id) REFERENCES enrollments(id,learner_id),
 FOREIGN KEY(enquiry_id,learner_id) REFERENCES enquiries(id,learner_id),
 CHECK(ends_at>starts_at), CHECK((status='cancelled')=(cancelled_at IS NOT NULL)),
 CHECK((kind='rto' AND status='completed')=(result IS NOT NULL)),
 CHECK((kind='garage' AND vehicle_id IS NOT NULL AND instructor_id IS NULL AND learner_id IS NULL) OR
 (kind='leave' AND instructor_id IS NOT NULL AND vehicle_id IS NULL AND learner_id IS NULL) OR
 (kind NOT IN ('leave','garage') AND learner_id IS NOT NULL AND (instructor_id IS NOT NULL OR kind='rto')
 AND (vehicle_id IS NOT NULL OR kind IN ('theory','simulator'))
 AND ((kind='trial' AND enquiry_id IS NOT NULL) OR (kind<>'trial' AND enrollment_id IS NOT NULL)))),
 CHECK((kind IN ('leave','garage','trial'))=(enrollment_id IS NULL)),
 CHECK((kind='trial')=(enquiry_id IS NOT NULL)),
 CHECK(status<>'completed' OR kind IN ('garage','leave','rto') OR
 (taught_minutes IS NOT NULL AND pay_rate IS NOT NULL AND taught_minutes*interval '1 minute'<=ends_at-starts_at)),
 EXCLUDE USING gist(vehicle_id WITH =,tstzrange(starts_at,ends_at,'[)') WITH &&) WHERE(status<>'cancelled'),
 EXCLUDE USING gist(instructor_id WITH =,tstzrange(starts_at,ends_at,'[)') WITH &&) WHERE(status<>'cancelled'),
 EXCLUDE USING gist(learner_id WITH =,tstzrange(starts_at,ends_at,'[)') WITH &&) WHERE(status<>'cancelled'));
CREATE INDEX course_slots ON slots(enrollment_id,kind,status);
CREATE INDEX upcoming ON slots(starts_at) WHERE status='booked';
CREATE UNIQUE INDEX one_test ON slots(enrollment_id) WHERE kind='rto' AND status='booked';
CREATE TABLE skill_notes(
 slot_id int REFERENCES slots, skill text, score int NOT NULL CHECK(score BETWEEN 1 AND 5), notes text,
 PRIMARY KEY(slot_id,skill));
CREATE TABLE questions(
 id serial PRIMARY KEY, topic text NOT NULL, prompt text NOT NULL, image_key text, options jsonb NOT NULL,
 correct_index int NOT NULL, CHECK(jsonb_typeof(options)='array' AND correct_index>=0 AND correct_index<jsonb_array_length(options)));
CREATE TABLE attempts(
 id serial PRIMARY KEY, learner_id int NOT NULL REFERENCES learners, taken_at timestamptz DEFAULT now(),
 threshold int NOT NULL CHECK(threshold BETWEEN 1 AND 100));
CREATE TABLE answers(
 attempt_id int REFERENCES attempts, question_id int REFERENCES questions, selected_index int NOT NULL,
 PRIMARY KEY(attempt_id,question_id));
CREATE TABLE vehicle_events(
 id serial PRIMARY KEY, vehicle_id int NOT NULL REFERENCES vehicles, kind text NOT NULL CHECK(kind IN ('fuel','service','breakdown','insurance','puc','registration','repair','fine','other')),
 occurred_at timestamptz NOT NULL DEFAULT now(), due_on date, amount numeric(12,2) NOT NULL DEFAULT 0 CHECK(amount>=0),
 odometer int, litres numeric(8,2), file_key text, details text, resolved_at timestamptz, assigned_to int REFERENCES users);
CREATE INDEX vehicle_due ON vehicle_events(due_on) WHERE resolved_at IS NULL;
CREATE INDEX fleet_history ON vehicle_events(vehicle_id,occurred_at);
CREATE TABLE driving_log(
 id serial PRIMARY KEY, vehicle_id int NOT NULL REFERENCES vehicles, slot_id int REFERENCES slots,
 learner_id int REFERENCES learners, staff_id int REFERENCES users, started_at timestamptz NOT NULL, ended_at timestamptz NOT NULL,
 CHECK(num_nonnulls(learner_id,staff_id)=1 AND ended_at>started_at),
 EXCLUDE USING gist(vehicle_id WITH =,tstzrange(started_at,ended_at,'[)') WITH &&));
CREATE TABLE invoices(
 id serial PRIMARY KEY, enrollment_id int NOT NULL REFERENCES enrollments, bill_no text UNIQUE NOT NULL,
 issued_at timestamptz NOT NULL DEFAULT now(), due_on date, UNIQUE(id,enrollment_id));
CREATE TABLE invoice_items(
 id serial PRIMARY KEY, invoice_id int NOT NULL REFERENCES invoices, slot_id int UNIQUE REFERENCES slots,
 category text NOT NULL CHECK(category IN ('course','extra','refresher','licence','government')),
 description text NOT NULL, base numeric(12,2) NOT NULL CHECK(base>=0), gst_pct numeric(5,2) NOT NULL CHECK(gst_pct BETWEEN 0 AND 100),
 gst numeric(12,2) GENERATED ALWAYS AS (round(base*gst_pct/100,2)) STORED);
CREATE TABLE payments(
 id serial PRIMARY KEY, invoice_id int NOT NULL REFERENCES invoices, amount numeric(12,2) NOT NULL CHECK(amount>0),
 method text NOT NULL CHECK(method IN ('cash','card','upi')), request_key text NOT NULL UNIQUE,
 paid_at timestamptz NOT NULL DEFAULT now(), received_by int REFERENCES users);
CREATE INDEX payments_bill ON payments(invoice_id);
CREATE INDEX payments_time ON payments(paid_at);
CREATE INDEX bill_lines ON invoice_items(invoice_id);
CREATE TABLE notifications(
 id serial PRIMARY KEY, event_key text NOT NULL UNIQUE, recipient_id int REFERENCES users, destination text,
 slot_id int REFERENCES slots, kind text NOT NULL, body text NOT NULL, send_at timestamptz NOT NULL,
 status text DEFAULT 'pending' NOT NULL CHECK(status IN ('pending','sending','sent','failed','cancelled')),
 sent_at timestamptz, retries int DEFAULT 0, CHECK(num_nonnulls(recipient_id,destination)>0));
CREATE INDEX pending_messages ON notifications(send_at) WHERE status='pending';
CREATE TABLE reviews(
 enrollment_id int PRIMARY KEY REFERENCES enrollments, offered_course_id int REFERENCES courses,
 stars int CHECK(stars BETWEEN 1 AND 5), feedback text, submitted_at timestamptz);

-- 02_rules.sql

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

-- 05_upgrade.sql

SET LOCAL TIME ZONE 'Asia/Kolkata';
CREATE TABLE instructor_payouts(
 slot_id int PRIMARY KEY REFERENCES slots, paid_at timestamptz NOT NULL DEFAULT now(),
 amount numeric(12,2) NOT NULL CHECK(amount>=0), payment_ref text NOT NULL, paid_by int NOT NULL REFERENCES users);
CREATE VIEW instructor_dues AS
 SELECT s.id slot_id,s.instructor_id,s.starts_at,s.taught_minutes,s.pay_rate,
 round(s.taught_minutes*s.pay_rate/60,2) payable,p.paid_at,p.payment_ref
 FROM slots s LEFT JOIN instructor_payouts p ON p.slot_id=s.id
 WHERE s.status='completed' AND s.kind NOT IN ('leave','garage','rto');
CREATE FUNCTION verify_payout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 SELECT payable INTO STRICT NEW.amount FROM instructor_dues WHERE slot_id=NEW.slot_id;
 RETURN NEW;
END $$;
CREATE TRIGGER payout_guard BEFORE INSERT ON instructor_payouts FOR EACH ROW EXECUTE FUNCTION verify_payout();
CREATE VIEW session_counts AS SELECT e.id enrollment_id,c.theory,c.simulators,
 count(*) FILTER(WHERE s.kind='theory' AND s.status='completed') theory_done,
 count(*) FILTER(WHERE s.kind='simulator' AND s.status='completed') simulator_done,
 c.simulators-count(*) FILTER(WHERE s.kind='simulator' AND (s.status<>'cancelled' OR s.late)) simulator_bookable
 FROM enrollments e JOIN courses c ON e.course_id=c.id LEFT JOIN slots s ON s.enrollment_id=e.id GROUP BY e.id,c.id;
CREATE VIEW rto_attempts AS SELECT id slot_id,enrollment_id,learner_id,vehicle_id,starts_at,result,
 row_number() OVER(PARTITION BY enrollment_id ORDER BY starts_at,id) attempt_no FROM slots WHERE kind='rto' AND status='completed';
CREATE VIEW readiness AS SELECT DISTINCT ON(l.id) l.id learner_id,q.id attempt_id,q.correct,q.total,q.ready
 FROM learners l LEFT JOIN quiz_scores q ON q.learner_id=l.id ORDER BY l.id,q.taken_at DESC,q.id DESC;
CREATE FUNCTION check_answer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM questions WHERE id=NEW.question_id AND NEW.selected_index BETWEEN 0 AND jsonb_array_length(options)-1)
 THEN RAISE EXCEPTION 'invalid choice'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER answer_guard BEFORE INSERT OR UPDATE ON answers FOR EACH ROW EXECUTE FUNCTION check_answer();
CREATE FUNCTION verify_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE eid int;
BEGIN
 SELECT enrollment_id INTO STRICT eid FROM invoices WHERE id=NEW.invoice_id FOR UPDATE;
 IF EXISTS(SELECT FROM payments WHERE invoice_id=NEW.invoice_id) THEN RAISE EXCEPTION 'bill already paid in part or full'; END IF;
 IF NEW.slot_id IS NOT NULL OR NEW.category IN ('extra','refresher') THEN
 IF NOT EXISTS(SELECT FROM slots WHERE id=NEW.slot_id AND enrollment_id=eid AND kind=NEW.category
 AND (status='completed' OR late)) THEN RAISE EXCEPTION 'wrong bill slot'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER line_guard BEFORE INSERT ON invoice_items FOR EACH ROW EXECUTE FUNCTION verify_line();
CREATE VIEW unbilled_lessons AS SELECT s.id slot_id,s.enrollment_id,s.kind,
 CASE WHEN s.kind='extra' THEN c.extra_price ELSE c.price END price
 FROM slots s JOIN enrollments e ON e.id=s.enrollment_id JOIN courses c ON c.id=e.course_id
 WHERE s.kind IN ('extra','refresher') AND (s.status='completed' OR s.late)
 AND NOT EXISTS(SELECT FROM invoice_items WHERE slot_id=s.id);
CREATE FUNCTION validate_driver() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.slot_id IS NOT NULL AND NOT EXISTS(SELECT FROM slots WHERE id=NEW.slot_id AND vehicle_id=NEW.vehicle_id
 AND status='completed' AND (NEW.learner_id IS NULL OR learner_id=NEW.learner_id)
 AND starts_at<=NEW.started_at AND ends_at>=NEW.ended_at) THEN RAISE EXCEPTION 'driver log mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER driver_guard BEFORE INSERT OR UPDATE ON driving_log FOR EACH ROW EXECUTE FUNCTION validate_driver();
CREATE FUNCTION extra_checks() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='cancelled' THEN RETURN NEW; END IF;
 IF NEW.kind='theory' AND NOT EXISTS(SELECT FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE e.id=NEW.enrollment_id AND c.theory IS NOT NULL)
 THEN RAISE EXCEPTION 'no theory'; END IF;
 IF NEW.kind='rto' AND EXISTS(SELECT FROM licence_cases WHERE enrollment_id=NEW.enrollment_id AND stage IN ('passed','dl_issued'))
 THEN RAISE EXCEPTION 'already passed'; END IF;
 IF NEW.kind='rto' AND EXISTS(SELECT FROM rto_attempts WHERE enrollment_id=NEW.enrollment_id AND (result='pass' OR starts_at>=NEW.starts_at))
 THEN RAISE EXCEPTION 'invalid retest'; END IF;
 IF NEW.kind NOT IN ('leave','garage') AND NEW.vehicle_id IS NOT NULL THEN
 PERFORM FROM vehicles WHERE id=NEW.vehicle_id AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'vehicle unavailable'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_booking BEFORE INSERT OR UPDATE ON slots FOR EACH ROW EXECUTE FUNCTION extra_checks();
CREATE SEQUENCE notice_revision;
CREATE FUNCTION slot_notice() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE dest text; rev text:=nextval('notice_revision')::text; msg text;
BEGIN
 IF NEW.learner_id IS NULL THEN RETURN NEW; END IF;
 SELECT phone INTO dest FROM learners WHERE id=NEW.learner_id;
 UPDATE notifications SET status='cancelled' WHERE slot_id=NEW.id AND status IN ('pending','failed') AND kind IN ('lesson','change');
 IF NEW.kind='rto' THEN
 UPDATE licence_cases SET stage=CASE WHEN NEW.status='booked' THEN 'test_booked' WHEN NEW.result='pass' THEN 'passed'
 WHEN NEW.result='fail' OR EXISTS(SELECT FROM rto_attempts WHERE enrollment_id=NEW.enrollment_id AND result='fail') THEN 'failed' ELSE 'll_issued' END
 WHERE enrollment_id=NEW.enrollment_id;
 IF NEW.result IS NOT NULL THEN
 INSERT INTO notifications(event_key,destination,slot_id,kind,body,send_at)
 VALUES('result-'||NEW.id,dest,NEW.id,'result',CASE WHEN NEW.result='pass' THEN 'Please review FirstGear and ask about our Refresher course.' ELSE 'Contact FirstGear for extra lessons and a retest.' END,now());
 END IF;
 END IF;
 IF NEW.status='booked' THEN
 msg:=NEW.kind||' '||to_char(NEW.starts_at AT TIME ZONE 'Asia/Kolkata','DD Mon YYYY HH24:MI')||' IST '||coalesce((SELECT label FROM vehicles WHERE id=NEW.vehicle_id),'')||coalesce(' with '||(SELECT full_name FROM instructors i JOIN users u ON u.id=i.user_id WHERE i.id=NEW.instructor_id),'');
 INSERT INTO notifications(event_key,destination,slot_id,kind,body,send_at)
 VALUES('rem-'||rev,dest,NEW.id,'lesson',msg,greatest(now(),NEW.starts_at-interval '24 hours'));
 IF TG_OP='UPDATE' AND NEW.starts_at>now()+interval '24 hours' THEN
 INSERT INTO notifications(event_key,destination,slot_id,kind,body,send_at) VALUES('move-'||rev,dest,NEW.id,'change','Updated '||msg,now());
 END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER slot_updates AFTER INSERT OR UPDATE ON slots FOR EACH ROW EXECUTE FUNCTION slot_notice();
CREATE VIEW due_tasks AS
 SELECT 'LL expiry' task,id ref,expires_on due_on FROM licence_cases WHERE stage NOT IN ('passed','dl_issued')
 UNION ALL SELECT 'LL test',id,(ll_test_at AT TIME ZONE 'Asia/Kolkata')::date FROM licence_cases WHERE stage='ll_test'
 UNION ALL SELECT 'Vehicle '||vehicle_id||' '||kind,id,due_on FROM vehicle_events WHERE resolved_at IS NULL
 UNION ALL SELECT 'Enquiry',q.id,(follow_up_at AT TIME ZONE 'Asia/Kolkata')::date FROM enquiries q WHERE lost_at IS NULL AND NOT EXISTS(SELECT FROM enrollments WHERE enquiry_id=q.id);
CREATE FUNCTION queue_due() RETURNS bigint LANGUAGE sql AS $$
 WITH pending AS (SELECT *,due_on-(now() AT TIME ZONE 'Asia/Kolkata')::date days FROM due_tasks),
 added AS (INSERT INTO notifications(event_key,recipient_id,kind,body,send_at)
 SELECT concat_ws(':',task,ref,due_on,u.id,CASE WHEN days<0 THEN -1 WHEN days<=1 THEN days WHEN days<=7 THEN 7 ELSE 30 END),
 u.id,'due',concat(task,' #',ref,' due ',due_on),now() FROM pending CROSS JOIN users u
 WHERE active AND role IN ('office','owner') AND days<=CASE WHEN task IN ('Enquiry','LL test') THEN 1 ELSE 30 END
 ON CONFLICT(event_key) DO NOTHING RETURNING id) SELECT count(*) FROM added
$$;
CREATE VIEW stranded AS SELECT s.* FROM slots s JOIN vehicles v ON v.id=s.vehicle_id
 WHERE NOT v.active AND s.status='booked' AND s.kind<>'garage';
CREATE FUNCTION replace_car(sid int) RETURNS int LANGUAGE plpgsql AS $$
DECLARE s slots%ROWTYPE; candidate int;
BEGIN
 SELECT * INTO STRICT s FROM slots WHERE id=sid AND status='booked' AND kind<>'garage' FOR UPDATE;
 FOR candidate IN SELECT v.id FROM vehicles v JOIN vehicles old ON old.id=s.vehicle_id
 WHERE v.id<>old.id AND v.active AND v.vehicle_type=old.vehicle_type AND (v.vehicle_type='scooter' OR v.dual_control)
 AND NOT EXISTS(SELECT FROM slots WHERE vehicle_id=v.id AND status<>'cancelled' AND starts_at<s.ends_at AND ends_at>s.starts_at)
 AND (s.kind<>'rto' OR EXISTS(SELECT FROM slots WHERE vehicle_id=v.id AND enrollment_id=s.enrollment_id AND kind IN ('lesson','extra') AND status='completed' AND ends_at<=s.starts_at))
 ORDER BY v.id FOR SHARE OF v SKIP LOCKED LOOP
 BEGIN
 UPDATE slots SET vehicle_id=candidate WHERE id=s.id;
 RETURN candidate;
 EXCEPTION WHEN exclusion_violation OR raise_exception OR no_data_found THEN NULL;
 END;
 END LOOP;
 RETURN NULL;
END $$;
CREATE FUNCTION on_breakdown() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r record; manager int;
BEGIN
 UPDATE vehicles SET active=false WHERE id=NEW.vehicle_id RETURNING manager_id INTO manager;
 INSERT INTO notifications(event_key,recipient_id,kind,body,send_at)
 SELECT concat('incident:',NEW.id,':',id),id,'breakdown','Vehicle '||NEW.vehicle_id||' breakdown. Check stranded bookings.',now()
 FROM users WHERE active AND (id=coalesce(NEW.assigned_to,manager) OR role IN ('office','owner','fleet'));
 FOR r IN SELECT s.id,l.phone FROM slots s JOIN learners l ON l.id=s.learner_id WHERE s.vehicle_id=NEW.vehicle_id AND s.status='booked'
 AND s.starts_at>=NEW.occurred_at ORDER BY s.starts_at FOR UPDATE OF s LOOP
 IF replace_car(r.id) IS NULL THEN
 UPDATE notifications SET status='cancelled' WHERE slot_id=r.id AND status='pending' AND kind IN ('lesson','change');
 INSERT INTO notifications(event_key,destination,slot_id,kind,body,send_at)
 VALUES(concat('delay:',NEW.id,':',r.id),r.phone,r.id,'change','Vehicle unavailable. Please contact the office for a replacement.',now());
 END IF;
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER breakdown AFTER INSERT ON vehicle_events FOR EACH ROW WHEN (NEW.kind='breakdown' AND NEW.resolved_at IS NULL) EXECUTE FUNCTION on_breakdown();
INSERT INTO notifications(event_key,destination,slot_id,kind,body,send_at)
 SELECT 'initial:'||s.id,l.phone,s.id,'lesson',s.kind||' '||to_char(s.starts_at AT TIME ZONE 'Asia/Kolkata','DD Mon YYYY HH24:MI')||' IST',greatest(now(),s.starts_at-interval '24 hours')
 FROM slots s JOIN learners l ON l.id=s.learner_id WHERE s.status='booked' AND s.starts_at>now()
 AND NOT EXISTS(SELECT FROM notifications WHERE slot_id=s.id AND kind='lesson' AND status<>'cancelled');

-- 08_completion.sql

CREATE OR REPLACE FUNCTION check_slot() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF (NOT v.active AND NOT (TG_OP='UPDATE' AND OLD.status='booked' AND NEW.status='completed' AND OLD.ends_at<=clock_timestamp()
 AND (OLD.starts_at,OLD.ends_at,OLD.vehicle_id,OLD.instructor_id) IS NOT DISTINCT FROM
 (NEW.starts_at,NEW.ends_at,NEW.vehicle_id,NEW.instructor_id))) OR v.vehicle_type<>typ OR (typ='car' AND NOT v.dual_control) THEN RAISE EXCEPTION 'invalid vehicle'; END IF;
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
CREATE OR REPLACE FUNCTION extra_checks() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='cancelled' THEN RETURN NEW; END IF;
 IF NEW.kind='theory' AND NOT EXISTS(SELECT FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE e.id=NEW.enrollment_id AND c.theory IS NOT NULL)
 THEN RAISE EXCEPTION 'no theory'; END IF;
 IF NEW.kind='rto' AND EXISTS(SELECT FROM licence_cases WHERE enrollment_id=NEW.enrollment_id AND stage IN ('passed','dl_issued'))
 THEN RAISE EXCEPTION 'already passed'; END IF;
 IF NEW.kind='rto' AND EXISTS(SELECT FROM rto_attempts WHERE enrollment_id=NEW.enrollment_id AND (result='pass' OR starts_at>=NEW.starts_at))
 THEN RAISE EXCEPTION 'invalid retest'; END IF;
 IF NEW.kind NOT IN ('leave','garage') AND NEW.vehicle_id IS NOT NULL THEN
 PERFORM FROM vehicles WHERE id=NEW.vehicle_id AND (active OR (TG_OP='UPDATE' AND OLD.status='booked' AND NEW.status='completed' AND OLD.ends_at<=clock_timestamp()
 AND (OLD.starts_at,OLD.ends_at,OLD.vehicle_id,OLD.instructor_id) IS NOT DISTINCT FROM
 (NEW.starts_at,NEW.ends_at,NEW.vehicle_id,NEW.instructor_id))) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'vehicle unavailable'; END IF;
 END IF;
 RETURN NEW;
END $$;

-- 11_history.sql

ALTER TABLE slots ADD COLUMN pickup_type text NOT NULL DEFAULT 'unknown' CHECK(pickup_type IN ('school','home','unknown')),
 ADD COLUMN pickup_verified_for int REFERENCES instructors,
 ADD COLUMN pickup_checked_at timestamptz;
CREATE FUNCTION reset_pickup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.starts_at,NEW.ends_at,NEW.pickup_address,NEW.pickup_type,NEW.vehicle_id,NEW.instructor_id)
 IS DISTINCT FROM (OLD.starts_at,OLD.ends_at,OLD.pickup_address,OLD.pickup_type,OLD.vehicle_id,OLD.instructor_id)
 THEN NEW.pickup_verified_for:=NULL; NEW.pickup_checked_at:=NULL;
 ELSIF NEW.pickup_verified_for IS DISTINCT FROM OLD.pickup_verified_for THEN
 NEW.pickup_checked_at:=CASE WHEN NEW.pickup_verified_for IS NOT NULL THEN clock_timestamp() END;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pickup_reset BEFORE UPDATE ON slots FOR EACH ROW EXECUTE FUNCTION reset_pickup();
CREATE TABLE bion_decisions(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,slot_id int NOT NULL REFERENCES slots,
 old_instructor_id int NOT NULL REFERENCES instructors,new_instructor_id int NOT NULL REFERENCES instructors,
 decided_by int NOT NULL REFERENCES users, decision text NOT NULL CHECK(decision IN ('approve','decline')),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
 before_metrics jsonb NOT NULL,after_metrics jsonb NOT NULL,rule_version text NOT NULL,
 snapshot_version text NOT NULL,request_key text UNIQUE NOT NULL CHECK(length(trim(request_key)) BETWEEN 1 AND 128),
 response_data jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(old_instructor_id<>new_instructor_id));
CREATE TABLE audit_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,decision_id bigint REFERENCES bion_decisions,
 actor_id int REFERENCES users,actor_role text NOT NULL,entity_type text NOT NULL,entity_id bigint NOT NULL,
 action text NOT NULL,old_values jsonb,new_values jsonb,request_id text NOT NULL, reason text,rule_version text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX audit_link ON audit_events(decision_id,id);
CREATE INDEX audit_actor ON audit_events(actor_id,created_at DESC);
CREATE INDEX audit_entity ON audit_events(entity_type,entity_id,created_at DESC);
CREATE INDEX audit_action ON audit_events(action,created_at DESC);
CREATE INDEX audit_time ON audit_events(created_at DESC,id DESC);
CREATE FUNCTION history_locked() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'append only' USING ERRCODE='42501'; END $$;
CREATE TRIGGER freeze_decisions BEFORE UPDATE OR DELETE OR TRUNCATE ON bion_decisions FOR EACH STATEMENT EXECUTE FUNCTION history_locked();
CREATE TRIGGER freeze_events BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_events FOR EACH STATEMENT EXECUTE FUNCTION history_locked();
CREATE INDEX audit_request ON audit_events(request_id);
ALTER TABLE notifications ADD COLUMN claimed_at timestamptz;
CREATE TABLE schema_migrations(version text PRIMARY KEY, applied_at timestamptz DEFAULT now());
CREATE TABLE operation_results(actor_id int REFERENCES users,scope text,request_key text,input_digest text NOT NULL,result jsonb NOT NULL,created_at timestamptz DEFAULT now(),PRIMARY KEY(actor_id,scope,request_key));
CREATE VIEW learner_inbox AS SELECT n.id,l.user_id,n.kind,n.body,n.sent_at,n.slot_id FROM notifications n LEFT JOIN slots s ON s.id=n.slot_id JOIN learners l ON l.id=s.learner_id WHERE n.status='sent' AND l.user_id IS NOT NULL AND (n.recipient_id=l.user_id OR (n.recipient_id IS NULL AND n.destination=l.phone));

-- 12_facts.sql

CREATE FUNCTION bion_load(day_ist date) RETURNS TABLE(shift_id int,trainer int,lo timestamptz,hi timestamptz,available numeric,booked numeric,stranded_count bigint,load_pct numeric,rate_paise bigint)
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH windows AS (
 SELECT h.id,i.id trainer,greatest(h.starts_at,(day_ist+time '06:00') AT TIME ZONE 'Asia/Kolkata') lo,
 least(h.ends_at,(day_ist+time '20:00') AT TIME ZONE 'Asia/Kolkata') hi,(i.hourly_rate*100)::bigint rate
 FROM shifts h JOIN instructors i ON i.id=h.instructor_id JOIN users u ON u.id=i.user_id WHERE u.active),
 totals AS (
 SELECT w.*, extract(epoch FROM hi-lo)/60-coalesce(sum(m) FILTER(WHERE kind='leave'),0) net,
 coalesce(sum(m) FILTER(WHERE kind IN ('trial','lesson','extra','refresher','theory','simulator') AND working),0) used_min,
 count(*) FILTER(WHERE NOT working) stuck
 FROM windows w LEFT JOIN LATERAL (
 SELECT s.kind,coalesce(v.active,true) working,extract(epoch FROM least(s.ends_at,w.hi)-greatest(s.starts_at,w.lo))/60 m
 FROM slots s LEFT JOIN vehicles v ON v.id=s.vehicle_id WHERE s.instructor_id=w.trainer AND s.status='booked'
 AND s.starts_at<w.hi AND s.ends_at>w.lo) x ON true
 WHERE hi>lo GROUP BY w.id,w.trainer,w.lo,w.hi,w.rate)
 SELECT id,trainer,lo,hi,net,used_min,stuck,100*used_min/nullif(net,0),rate FROM totals
$$;
-- A conservative version includes all same-day bookings and availability facts. No addresses leave the database.
CREATE FUNCTION bion_version(sid int) RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp SET timezone='UTC' AS $$
 WITH target AS (SELECT s.*,(starts_at AT TIME ZONE 'Asia/Kolkata')::date d FROM slots s WHERE id=sid)
 SELECT encode(sha256(convert_to(jsonb_build_array('facts-v1',t.id,t.starts_at,t.ends_at,t.learner_id,t.vehicle_id,t.instructor_id,t.enrollment_id,t.pickup_type,t.pickup_address,t.pickup_verified_for,t.pickup_checked_at,l.wants_woman,
 (SELECT jsonb_agg(jsonb_build_array(h.id,h.starts_at,h.ends_at,h.instructor_id) ORDER BY h.id) FROM shifts h WHERE h.starts_at<((d+1)::timestamp AT TIME ZONE 'Asia/Kolkata') AND h.ends_at>(d::timestamp AT TIME ZONE 'Asia/Kolkata')),
 (SELECT jsonb_agg(jsonb_build_array(s.id,s.instructor_id,s.kind,s.status,s.vehicle_id,s.starts_at,s.ends_at,s.pickup_address,s.pickup_type) ORDER BY s.id) FROM slots s WHERE s.starts_at<((d+1)::timestamp AT TIME ZONE 'Asia/Kolkata') AND s.ends_at>(d::timestamp AT TIME ZONE 'Asia/Kolkata')),
 (SELECT jsonb_agg(jsonb_build_array(i.id,i.gender,i.qualification,i.hourly_rate,u.active) ORDER BY i.id) FROM instructors i JOIN users u ON u.id=i.user_id),
 (SELECT jsonb_agg(jsonb_build_array(v.id,v.active,v.dual_control,v.vehicle_type) ORDER BY v.id) FROM vehicles v),
 (SELECT jsonb_agg(id ORDER BY id) FROM vehicle_events WHERE vehicle_id=t.vehicle_id AND kind='breakdown' AND resolved_at IS NULL)
 )::text,'UTF8')),'hex') FROM target t JOIN learners l ON l.id=t.learner_id
$$;
CREATE FUNCTION bion_candidates(sid int) RETURNS TABLE(candidate int,active boolean,qualified boolean,covered boolean,preference_ok boolean,overlap_found boolean,pickup_ok boolean,vehicle_ok boolean,rate_paise bigint) LANGUAGE sql STABLE AS $$
 SELECT i.id,u.active,i.qualification IN ('both',v.vehicle_type),
 EXISTS(SELECT FROM shifts WHERE instructor_id=i.id AND starts_at<=s.starts_at AND ends_at>=s.ends_at),
 l.wants_woman IS NOT TRUE OR i.gender IS NOT DISTINCT FROM 'female',
 EXISTS(SELECT FROM slots z WHERE z.id<>s.id AND z.status<>'cancelled' AND z.starts_at<s.ends_at AND z.ends_at>s.starts_at AND (z.instructor_id=i.id OR z.vehicle_id=s.vehicle_id OR z.learner_id=s.learner_id)),
 s.pickup_type='school' OR (s.pickup_type='home' AND s.pickup_verified_for IS NOT DISTINCT FROM i.id AND s.pickup_checked_at IS NOT NULL AND nullif(trim(s.pickup_address),'') IS NOT NULL),
 v.active AND (v.vehicle_type='scooter' OR v.dual_control) AND NOT EXISTS(SELECT FROM vehicle_events WHERE vehicle_id=v.id AND kind='breakdown' AND resolved_at IS NULL),
 (i.hourly_rate*100)::bigint FROM slots s JOIN vehicles v ON v.id=s.vehicle_id JOIN learners l ON l.id=s.learner_id JOIN instructors i ON i.id<>s.instructor_id JOIN users u ON u.id=i.user_id WHERE s.id=sid
$$;

-- 13_audit.sql

CREATE FUNCTION capture_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE a int:=nullif(current_setting('fg.actor',true),'')::int; d bigint:=nullif(current_setting('fg.decision',true),'')::bigint;
 k text:=coalesce(nullif(current_setting('fg.request',true),''),'tx-'||txid_current()); who text;
 j jsonb:=to_jsonb(NEW); p jsonb:=to_jsonb(OLD); b jsonb; f jsonb;
 why text:=nullif(current_setting('fg.reason',true),''); ver text;
 fields text[]:=string_to_array('id,slot_id,learner_id,enrollment_id,course_id,vehicle_id,instructor_id,user_id,question_id,attempt_id,role,active,stage,status,kind,result,amount,base,gst_pct,invoice_id,method,starts_at,ends_at,verified_by,score,taught_minutes,paid_by,decision,old_instructor_id,new_instructor_id,ll_issued,dl_number_present,follow_up_at,lost_at,resolved_at,due_on,send_at,sent_at,retries,claimed_at,gender,qualification,hourly_rate,pay_rate,preferred_time,wants_woman,licence_type,source,vehicle_type,pickup_type,pickup_verified_for,application_stage,ll_test_at,signed_at,paid_at,stars,category,pays_fees,started_at,ended_at,staff_id',',');
BEGIN
 IF TG_TABLE_NAME='bion_decisions' THEN d:=NEW.id; k:=NEW.request_key; a:=NEW.decided_by; END IF;
 IF d IS NOT NULL THEN SELECT reason,rule_version INTO why,ver FROM bion_decisions WHERE id=d; END IF;
 SELECT role INTO who FROM users WHERE id=a;
 IF TG_TABLE_NAME='notifications' OR pg_trigger_depth()>1 THEN who:='system'; END IF;
 SELECT jsonb_object_agg(key,value) INTO b FROM jsonb_each(p) WHERE key=ANY(fields) AND p->key IS DISTINCT FROM j->key;
 SELECT jsonb_object_agg(key,value) INTO f FROM jsonb_each(j) WHERE key=ANY(fields) AND p->key IS DISTINCT FROM j->key;
 INSERT INTO audit_events(decision_id,actor_id,actor_role,entity_type,entity_id,action,old_values,new_values,request_id,reason,rule_version)
 VALUES(d,a,coalesce(who,'system'),TG_TABLE_NAME,coalesce(j->>'id',j->>'slot_id',j->>'learner_id',j->>'enrollment_id',j->>'attempt_id')::bigint,
 CASE WHEN TG_TABLE_NAME='slots' AND p IS NOT NULL AND p->'instructor_id' IS DISTINCT FROM j->'instructor_id' THEN 'reassigned'
 WHEN TG_TABLE_NAME='bion_decisions' THEN j->>'decision' ELSE lower(TG_OP) END,b,f,k,why,ver);
 RETURN NEW;
END $$;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY string_to_array('users,learners,guardians,enquiries,documents,enrollments,instructors,shifts,vehicles,licence_cases,slots,skill_notes,attempts,vehicle_events,driving_log,invoices,invoice_items,payments,notifications,reviews,instructor_payouts,bion_decisions',',') LOOP
 EXECUTE format('CREATE TRIGGER audit_capture AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION capture_event()',t);
 END LOOP;
END $$;
CREATE FUNCTION record_bion(sid int,dest int,choice text,why text,before_data jsonb,after_data jsonb,rules text,expected text,digest text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE a int:=current_setting('fg.actor')::int; k text:=current_setting('fg.request'); s slots%ROWTYPE; did bigint;
BEGIN
 IF NOT EXISTS(SELECT FROM users WHERE id=a AND active AND role='owner') THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO STRICT s FROM slots WHERE id=sid FOR UPDATE;
 IF expected IS DISTINCT FROM bion_version(sid) OR s.status<>'booked' OR s.kind NOT IN ('lesson','extra','refresher') OR s.starts_at<clock_timestamp()+interval '3 hours' THEN RAISE EXCEPTION 'STALE_SCENARIO'; END IF;
 IF choice='approve' AND NOT EXISTS(SELECT FROM bion_candidates(sid) WHERE candidate=dest AND active AND qualified AND covered AND preference_ok AND NOT overlap_found AND pickup_ok AND vehicle_ok) THEN RAISE EXCEPTION 'STALE_SCENARIO'; END IF;
 INSERT INTO bion_decisions(slot_id,old_instructor_id,new_instructor_id,decided_by,decision,reason,before_metrics,after_metrics,rule_version,snapshot_version,request_key,response_data)
 VALUES(sid,s.instructor_id,dest,a,choice,why,before_data,after_data,rules,expected,k,jsonb_build_object('digest',digest,'slot_id',sid,'instructor_id',CASE WHEN choice='approve' THEN dest ELSE s.instructor_id END,'decision',choice,'start',s.starts_at,'end',s.ends_at,'vehicle',s.vehicle_id,'learner',s.learner_id));
 SELECT id INTO STRICT did FROM bion_decisions WHERE request_key=k;
 PERFORM set_config('fg.decision',did::text,true);
 RETURN did;
END $$;
CREATE FUNCTION verify_decision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM slots s WHERE s.id=NEW.slot_id AND s.status='booked' AND s.instructor_id=(NEW.response_data->>'instructor_id')::int AND s.starts_at=(NEW.response_data->>'start')::timestamptz AND s.ends_at=(NEW.response_data->>'end')::timestamptz AND s.vehicle_id=(NEW.response_data->>'vehicle')::int AND s.learner_id=(NEW.response_data->>'learner')::int)
 OR (SELECT count(*) FROM audit_events WHERE decision_id=NEW.id AND action='reassigned' AND entity_id=NEW.slot_id)<>(CASE WHEN NEW.decision='approve' THEN 1 ELSE 0 END)
 THEN RAISE EXCEPTION 'decision and slot mismatch'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER decision_guard AFTER INSERT ON bion_decisions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_decision();

-- 14_access.sql

DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='firstgear_app') THEN CREATE ROLE firstgear_app LOGIN; END IF; END $$;
GRANT USAGE ON SCHEMA public TO firstgear_app;
GRANT SELECT ON users,learners,guardians,courses,enquiries,documents,enrollments,instructors,shifts,vehicles,licence_cases,slots,skill_notes,questions,attempts,answers,vehicle_events,driving_log,invoices,invoice_items,payments,notifications,reviews,instructor_payouts,bion_decisions,audit_events,operation_results,course_balance,bills,quiz_scores,fine_trace,licence_tracker,instructor_dues,session_counts,rto_attempts,readiness,unbilled_lessons,stranded,due_tasks,learner_inbox TO firstgear_app;
GRANT INSERT,UPDATE ON users,learners,guardians,enquiries,documents,enrollments,instructors,shifts,vehicles,licence_cases,slots,skill_notes,vehicle_events,driving_log,notifications,reviews TO firstgear_app;
GRANT INSERT ON invoices,invoice_items,payments,attempts,answers,questions,instructor_payouts,operation_results TO firstgear_app;
GRANT USAGE ON SEQUENCE users_id_seq,learners_id_seq,enquiries_id_seq,documents_id_seq,enrollments_id_seq,instructors_id_seq,shifts_id_seq,vehicles_id_seq,licence_cases_id_seq,slots_id_seq,questions_id_seq,attempts_id_seq,vehicle_events_id_seq,driving_log_id_seq,invoices_id_seq,invoice_items_id_seq,payments_id_seq,notifications_id_seq,notice_revision TO firstgear_app;
ALTER FUNCTION take_payment(int,numeric,text,text,int) SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp;
ALTER FUNCTION verify_line() SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp;
DO $$
DECLARE f regprocedure;
BEGIN
 FOR f IN SELECT oid::regprocedure FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('record_bion','take_payment','replace_car','queue_due','bion_load','bion_version','bion_candidates','capture_event','verify_line') LOOP
 EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC',f);
 IF f::text NOT LIKE 'capture_event%' AND f::text NOT LIKE 'verify_line%' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO firstgear_app',f); END IF;
 END LOOP;
END $$;
INSERT INTO schema_migrations(version) VALUES('01'),('02'),('05'),('08'),('11'),('12'),('13'),('14');

COMMIT;
SELECT * FROM schema_migrations;