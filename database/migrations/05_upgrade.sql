BEGIN;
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
COMMIT;
