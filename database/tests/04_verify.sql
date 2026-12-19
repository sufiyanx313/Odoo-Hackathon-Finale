-- After 03_demo, same day. Data rolled back. Sequence gaps are normal.
BEGIN;
SET LOCAL TIME ZONE 'Asia/Kolkata';
CREATE TEMP TABLE boundary (LIKE slots INCLUDING GENERATED INCLUDING DEFAULTS);
DO $$
BEGIN
 IF NOT EXISTS(SELECT FROM course_balance WHERE enrollment_id=1 AND remaining=19 AND bookable=18) THEN RAISE EXCEPTION 'balance'; END IF;
 IF NOT EXISTS(SELECT FROM bills WHERE id=1 AND total=11000 AND outstanding=5500) THEN RAISE EXCEPTION 'bill'; END IF;
 PERFORM take_payment(1,5500,'upi','demo-001',1);
 IF (SELECT count(*) FROM payments WHERE invoice_id=1)<>1 THEN RAISE EXCEPTION 'duplicate'; END IF;
 BEGIN
  PERFORM take_payment(1,5501,'cash','over',1);
  RAISE EXCEPTION 'accepted overpayment';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'overpayment' THEN RAISE; END IF; END;
 IF NOT EXISTS(SELECT FROM fine_trace WHERE learner_id=1) THEN RAISE EXCEPTION 'fine'; END IF;
 IF NOT EXISTS(SELECT FROM quiz_scores WHERE ready) THEN RAISE EXCEPTION 'quiz'; END IF;
 BEGIN
  INSERT INTO slots(kind,vehicle_id,starts_at,ends_at) SELECT 'garage',1,starts_at+interval '5 minutes',ends_at FROM slots WHERE id=2;
  RAISE EXCEPTION 'garage conflict';
 EXCEPTION WHEN exclusion_violation THEN NULL; END;
 BEGIN
  INSERT INTO slots(kind,instructor_id,starts_at,ends_at) SELECT 'leave',1,starts_at,ends_at FROM slots WHERE id=2;
  RAISE EXCEPTION 'leave conflict';
 EXCEPTION WHEN exclusion_violation THEN NULL; END;
 BEGIN
  INSERT INTO slots(kind,learner_id,enrollment_id,vehicle_id,starts_at,ends_at) VALUES('rto',1,1,1,current_date-6+time '10:00',current_date-6+time '11:00');
  RAISE EXCEPTION 'early test';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'outside LL window' THEN RAISE; END IF; END;
 INSERT INTO slots(kind,learner_id,enrollment_id,vehicle_id,starts_at,ends_at) VALUES('rto',1,1,1,current_date+1+time '07:45',current_date+1+time '08:45');
 UPDATE slots SET vehicle_id=2 WHERE id=2;
 UPDATE slots SET status='cancelled' WHERE id=2;
 IF (SELECT bookable FROM course_balance WHERE enrollment_id=1)<>19 THEN RAISE EXCEPTION 'early cancel'; END IF;
 INSERT INTO boundary(kind,learner_id,enrollment_id,instructor_id,vehicle_id,starts_at,ends_at,status,cancelled_at)
 VALUES('lesson',1,1,1,1,now()+interval '3 hours',now()+interval '225 minutes','cancelled',now()),
 ('lesson',1,1,1,1,now()+interval '179 minutes',now()+interval '224 minutes','cancelled',now());
 IF (SELECT count(*) FROM boundary WHERE late)<>1 THEN RAISE EXCEPTION '3 hour boundary'; END IF;
END $$;
SELECT 'PASS' AS demo_checks;
ROLLBACK;
