-- After 10 on the same day. Run as migration owner with SET ROLE rights.
BEGIN;
SET LOCAL TIME ZONE 'Asia/Kolkata';
SET LOCAL ROLE firstgear_app;
DO $$
DECLARE a int; b int; sid int; own int; ver text; did bigint; s slots%ROWTYPE; e int; late_id int; bill int;
BEGIN
 SELECT id INTO STRICT own FROM users WHERE phone='bion-owner';
 SELECT i.id INTO STRICT b FROM instructors i JOIN users u ON i.user_id=u.id WHERE u.phone='bion-2';
 SELECT z.* INTO STRICT s FROM slots z JOIN learners l ON l.id=z.learner_id WHERE l.phone='bion-L4';
 sid:=s.id; a:=s.instructor_id;
 IF NOT EXISTS(SELECT FROM bion_load(current_date+10) WHERE trainer=a AND available=360 AND booked=315) OR NOT EXISTS(SELECT FROM bion_load(current_date+10) WHERE trainer=b AND available=360 AND booked=135) THEN RAISE EXCEPTION 'load'; END IF;
 IF NOT EXISTS(SELECT FROM bion_candidates(sid) WHERE candidate=b AND NOT overlap_found AND pickup_ok AND qualified) OR NOT EXISTS(SELECT FROM bion_candidates(sid) WHERE overlap_found) THEN RAISE EXCEPTION 'candidates'; END IF;
 PERFORM set_config('fg.actor',own::text,true); PERFORM set_config('fg.request','test-1',true);
 ver:=bion_version(sid);
 BEGIN
 INSERT INTO slots(kind,instructor_id,starts_at,ends_at) VALUES('leave',b,s.starts_at,s.ends_at);
 PERFORM record_bion(sid,b,'approve','balance','{}','{}','v1',ver,'stale');
 RAISE EXCEPTION 'stale accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'STALE_SCENARIO' THEN RAISE; END IF; END;
 did:=record_bion(sid,b,'approve','balance','{}','{"delta_paise":-3000}','v1',ver,'test');
 UPDATE slots SET instructor_id=b,starts_at=s.starts_at,ends_at=s.ends_at,vehicle_id=s.vehicle_id WHERE id=sid AND learner_id=s.learner_id AND status='booked' AND starts_at>=now()+interval '3 hours';
 SET CONSTRAINTS decision_guard IMMEDIATE;
 IF NOT EXISTS(SELECT FROM audit_events WHERE decision_id=did AND action='reassigned') OR NOT EXISTS(SELECT FROM audit_events WHERE decision_id=did AND entity_type='notifications') THEN RAISE EXCEPTION 'history'; END IF;
 PERFORM set_config('fg.decision','',true); PERFORM set_config('fg.request','test-2',true);
 PERFORM record_bion(sid,a,'decline','keep','{}','{}','v1',bion_version(sid),'no');
 BEGIN UPDATE audit_events SET action='bad'; RAISE EXCEPTION 'edit allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM bion_decisions; RAISE EXCEPTION 'delete allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('fg.decision','',true); PERFORM set_config('fg.request','test-3',true);
 INSERT INTO invoices(enrollment_id,bill_no) VALUES(s.enrollment_id,'t') RETURNING id INTO bill;
 INSERT INTO invoice_items(invoice_id,category,description,base,gst_pct) VALUES(bill,'course','test',100,0);
 PERFORM take_payment(bill,50,'cash','test-payment',own);
 INSERT INTO slots(kind,instructor_id,learner_id,enrollment_id,vehicle_id,starts_at,ends_at)
 SELECT 'lesson',a,learner_id,enrollment_id,vehicle_id,current_date-1+time '09:00',current_date-1+time '09:45' FROM slots WHERE status='completed' LIMIT 1 RETURNING id INTO late_id;
 INSERT INTO vehicle_events(vehicle_id,kind) SELECT id,'breakdown' FROM vehicles WHERE plate='BION-7';
 UPDATE slots SET status='completed',taught_minutes=45 WHERE id=late_id;
 IF NOT EXISTS(SELECT FROM slots z JOIN vehicles v ON v.id=z.vehicle_id WHERE z.kind='lesson' AND v.plate='BION-8' AND z.starts_at::date=current_date+4) OR NOT EXISTS(SELECT FROM stranded WHERE starts_at::date=current_date+5) THEN RAISE EXCEPTION 'replacement'; END IF;
END $$;
SELECT 'PASS team' checks;
ROLLBACK;
