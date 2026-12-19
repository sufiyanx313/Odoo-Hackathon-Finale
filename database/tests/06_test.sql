BEGIN;
SET LOCAL TIME ZONE 'Asia/Kolkata';
DO $$
DECLARE t int; n int;
BEGIN
 INSERT INTO instructor_payouts(slot_id,payment_ref,paid_by) VALUES(1,'test',1);
 IF (SELECT amount FROM instructor_payouts WHERE slot_id=1) IS DISTINCT FROM 150 THEN RAISE EXCEPTION 'pay'; END IF;
 IF queue_due()<1 OR queue_due()<>0 THEN RAISE EXCEPTION 'due'; END IF;
 INSERT INTO vehicle_events(vehicle_id,kind) VALUES(1,'breakdown');
 IF (SELECT vehicle_id FROM slots WHERE id=2)<>2 THEN RAISE EXCEPTION 'replacement'; END IF;
 INSERT INTO vehicle_events(vehicle_id,kind) VALUES(2,'breakdown');
 IF NOT EXISTS(SELECT FROM stranded WHERE id=2) THEN RAISE EXCEPTION 'stranded'; END IF;
 UPDATE vehicles SET active=true;
 FOR n IN 1..2 LOOP
 INSERT INTO slots(kind,learner_id,enrollment_id,vehicle_id,starts_at,ends_at) VALUES('rto',1,1,1,current_date+n+time '10:00',current_date+n+time '11:00') RETURNING id INTO t;
 UPDATE slots SET status='completed',result=CASE WHEN n=1 THEN 'fail' ELSE 'pass' END WHERE id=t;
 END LOOP;
 IF NOT EXISTS(SELECT FROM rto_attempts WHERE attempt_no=2 AND result='pass') OR NOT EXISTS(SELECT FROM licence_cases WHERE stage='passed') THEN RAISE EXCEPTION 'retest'; END IF;
 FOR n IN 1..4 LOOP
 INSERT INTO slots(kind,learner_id,enrollment_id,instructor_id,starts_at,ends_at) VALUES('simulator',1,1,1,current_date+n+time '09:00',current_date+n+time '09:30');
 END LOOP;
 IF (SELECT simulator_bookable FROM session_counts WHERE enrollment_id=1)<>0 THEN RAISE EXCEPTION 'quota'; END IF;
 BEGIN
 INSERT INTO slots(kind,learner_id,enrollment_id,instructor_id,starts_at,ends_at) VALUES('simulator',1,1,1,current_date+5+time '09:00',current_date+5+time '09:30');
 RAISE EXCEPTION 'fifth accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'simulator quota full' THEN RAISE; END IF; END;
END $$;
SELECT 'PASS upgrade' AS checks;
ROLLBACK;
