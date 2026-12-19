-- FirstGear synthetic demo v1. Run on a DEMO copy of development only, as database owner.
-- Pause outbound workers. All DEMO contacts and file keys are fictional. GST is illustrative.
BEGIN;
SET LOCAL search_path=public,pg_catalog;
SET LOCAL TIME ZONE 'Asia/Kolkata';
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='120s';
DO $demo$
DECLARE
 uid int; own int; parentid int; lid int; eq int; en int; sid int; bid int; aid int; tid int; vid int;
 trainers int[]:='{}'; fleet int[]:='{}'; qs int[]:='{}'; c courses%ROWTYPE;
 d date:=current_date; t timestamptz; joined timestamptz; typ text; nm text; ph text; zone text;
 g int; r int; k int; due numeric; sample int; test_pass boolean; did bigint;
BEGIN
 PERFORM pg_advisory_xact_lock(30420261);
 IF EXISTS(SELECT FROM users WHERE phone='FGD1-owner') THEN RAISE NOTICE 'FGD1 already loaded. No changes.'; RETURN; END IF;
 IF (SELECT count(*) FROM schema_migrations WHERE version IN ('01','02','05','08','11','12','13','14'))<>8 THEN RAISE EXCEPTION 'Use final FirstGear schema'; END IF;
 PERFORM set_config('fg.request','FGD1-setup',true),set_config('fg.reason','Synthetic demo only',true),set_config('fg.actor','',true),set_config('fg.decision','',true);
 INSERT INTO users(full_name,phone,role) VALUES('Demo Supervisor','FGD1-owner','owner') RETURNING id INTO own;
 PERFORM set_config('fg.actor',own::text,true);
 FOR a IN 1..10 LOOP
  INSERT INTO users(full_name,phone,role) VALUES((ARRAY['Neha','Kavya','Arjun','Farhan','Isha','Nikhil','Tanvi','Kabir','Sara','Om'])[a]||' [Demo]','FGD1-I'||a,'instructor') RETURNING id INTO uid;
  INSERT INTO instructors(user_id,gender,qualification,hourly_rate) VALUES(uid,CASE WHEN a IN(1,2,5,7,9) THEN 'female' ELSE 'male' END,CASE WHEN a<=7 THEN 'car' ELSE 'scooter' END,180+10*a) RETURNING id INTO tid;
  trainers:=array_append(trainers,tid);
  INSERT INTO shifts(instructor_id,starts_at,ends_at)
   SELECT tid,d+x+time '06:00',d+x+time '12:00' FROM generate_series(-23,4) x;
  INSERT INTO shifts(instructor_id,starts_at,ends_at)
   SELECT tid,d+x+time '16:00',d+x+time '20:00' FROM generate_series(0,4) x WHERE a%2=0;
 END LOOP;
 FOR a IN 1..18 LOOP
  typ:=CASE WHEN a<=12 THEN 'car' ELSE 'scooter' END;
  INSERT INTO vehicles(plate,label,vehicle_type,dual_control) VALUES('FGD1-V'||a,'Demo '||typ||' '||a,typ,a<=12) RETURNING id INTO vid;
  fleet:=array_append(fleet,vid);
  INSERT INTO vehicle_events(vehicle_id,kind,amount,litres,occurred_at) VALUES(vid,'fuel',100*a, a,d-6);
  INSERT INTO vehicle_events(vehicle_id,kind,amount,occurred_at,due_on) VALUES(vid,CASE WHEN a%2=0 THEN 'service' ELSE 'insurance' END,900+a*40,d-60,d+a);
 END LOOP;
 FOR k IN 1..10 LOOP
  INSERT INTO questions(topic,prompt,options,correct_index) VALUES('FGD1 Practice',
  (ARRAY['Red signal','Before reversing','Zebra crossing','Wet road','Before changing lanes','Stop sign shape','Ambulance approaching','When tired','No entry sign','Helmet strap'])[k],
  (ARRAY['["Stop","Accelerate"]','["Ignore mirrors","Check surroundings"]','["Pedestrians","Parking"]','["Brake sharply","Allow more stopping distance"]','["Check blind spots","Turn immediately"]','["Circle","Octagon"]','["Give way safely","Race ahead"]','["Speed up","Rest safely"]','["Do not enter","Enter quickly"]','["Loose","Fastened"]'])[k]::jsonb,(k-1)%2) RETURNING id INTO uid;
  qs:=array_append(qs,uid);
 END LOOP;
 FOR n IN 1..150 LOOP
  g:=1+(n-1)%10; r:=(n-1)/10;
  PERFORM set_config('fg.request','FGD1-person-'||n,true);
  SELECT * INTO STRICT c FROM courses WHERE active AND name=CASE WHEN g>7 THEN 'Two-Wheeler' WHEN r IN(8,11) THEN 'Refresher' WHEN r%3=0 THEN 'Car + Licence' ELSE 'Car Learner' END;
  nm:=(ARRAY['Aarav','Riya','Zoya','Ishan','Anaya','Dev','Sana','Ved','Meera','Adil','Asha','Rohan','Aditi','Aman','Maya'])[1+(n-1)%15]||' '||
  (ARRAY['Patil','Sheikh','Joshi','More','Khan','Shah','Roy','Desai','Rao','Jadhav'])[1+(n-1)/15]||' [Demo]';
  ph:='FGD1-L'||n; zone:=(ARRAY['Bopodi','Aundh','Baner','Kothrud','Pashan'])[1+n%5]||', Pune';
  joined:=d-(CASE WHEN r=0 THEN 28 WHEN n>120 THEN 2 ELSE 7+n%18 END)+time '10:00';
  IF n<=120 THEN
   INSERT INTO users(full_name,phone,role,created_at) VALUES(nm,ph,'learner',joined) RETURNING id INTO uid;
  ELSE uid:=NULL; END IF;
  INSERT INTO learners(user_id,full_name,phone,dob,address,pickup_address,preferred_time,wants_woman,licence_type,created_at)
  VALUES(uid,nm,ph,d-(7000+n*40),zone,CASE WHEN c.pickup THEN zone END,time '06:00'+(r%6)*interval '1 hour',g IN (1,5,9),
    CASE WHEN n>120 THEN 'none' WHEN c.included=0 THEN 'permanent' ELSE 'learner' END,joined-interval '1 day') RETURNING id INTO lid;
  INSERT INTO enquiries(learner_id,course_id,vehicle_type,source,contact_name,contact_phone,created_at,follow_up_at,lost_at)
  VALUES(lid,c.id,c.vehicle_type,(ARRAY['call','walk_in','whatsapp'])[1+n%3],nm,ph,joined-interval '1 day',CASE WHEN n BETWEEN 121 AND 140 THEN d+2 END,CASE WHEN n>140 THEN joined END) RETURNING id INTO eq;
  IF n>120 THEN CONTINUE; END IF;
  IF n%5=0 THEN
   INSERT INTO users(full_name,phone,role) VALUES('Demo Parent '||n,'FGD1-P'||n,'parent') RETURNING id INTO parentid;
   INSERT INTO guardians VALUES(lid,parentid,'parent',true);
  END IF;
  INSERT INTO documents(learner_id,kind,storage_key,verified_by,uploaded_at) SELECT lid,x,'FGD1/mock/'||n||'/'||x,own,joined FROM unnest(ARRAY['id','address','photo']) x;
  INSERT INTO enrollments(learner_id,course_id,enquiry_id,signed_form_key,signed_at,joined_at) VALUES(lid,c.id,eq,'FGD1/mock/form/'||n,joined,joined) RETURNING id INTO en;
  IF c.rto_support THEN INSERT INTO licence_cases(enrollment_id,stage,ll_number,ll_issued) VALUES(en,'ll_issued','FGD1-LL'||n,d-45); END IF;
  INSERT INTO attempts(learner_id,taken_at,threshold) VALUES(lid,joined+interval '1 hour',80) RETURNING id INTO aid;
  INSERT INTO answers SELECT aid,qs[x],CASE WHEN x<=6+n%5 THEN (x-1)%2 ELSE x%2 END FROM generate_series(1,10) x;
  tid:=trainers[g]; vid:=fleet[CASE WHEN g>7 THEN g+5+3*(r%2) WHEN r%2=1 AND g<=5 THEN g+7 ELSE g END];
  FOR j IN 1..(CASE WHEN r=0 THEN c.included WHEN c.included=0 THEN 1 ELSE 2 END) LOOP
   t:=d+(CASE WHEN r=0 THEN j-c.included-4 ELSE -6+2*j+r/6 END)+time '06:00'+(r%6)*interval '1 hour';
   INSERT INTO slots(kind,learner_id,enrollment_id,instructor_id,vehicle_id,starts_at,ends_at,status,taught_minutes,pickup_type)
   VALUES(CASE WHEN c.included=0 THEN 'refresher' ELSE 'lesson' END,lid,en,tid,vid,t,t+c.minutes*interval '1 minute','completed',c.minutes,'school') RETURNING id INTO sid;
   INSERT INTO skill_notes VALUES(sid,'Steering',least(5,2+j),'Demo assessment'),(sid,CASE WHEN g>7 THEN 'Balance' ELSE 'Reverse parking' END,least(5,1+j),'Practise observation');
   INSERT INTO driving_log(vehicle_id,slot_id,learner_id,started_at,ended_at) VALUES(vid,sid,lid,t,t+c.minutes*interval '1 minute');
   IF j%2=0 THEN INSERT INTO instructor_payouts(slot_id,payment_ref,paid_by) VALUES(sid,'FGD1-pay-'||sid,own); END IF;
   IF j=1 AND n%20=0 THEN INSERT INTO vehicle_events(vehicle_id,kind,amount,occurred_at) VALUES(vid,'fine',500,t+interval '10 minutes'); END IF;
  END LOOP;
  INSERT INTO invoices(enrollment_id,bill_no,issued_at,due_on) VALUES(en,'FGD1-B'||n,CASE WHEN c.included=0 THEN t+interval '1 hour' ELSE joined END,d+5) RETURNING id INTO bid;
  INSERT INTO invoice_items(invoice_id,category,description,base,gst_pct,slot_id) VALUES(bid,CASE WHEN c.included=0 THEN 'refresher' ELSE 'course' END,c.name,c.price,18,CASE WHEN c.included=0 THEN sid END);
  IF c.rto_support THEN INSERT INTO invoice_items(invoice_id,category,description,base,gst_pct) VALUES(bid,'government','Example RTO fee',300,0); END IF;
  SELECT total INTO due FROM bills WHERE id=bid;
  IF r=0 OR n%4<>0 THEN
   PERFORM take_payment(bid,CASE WHEN r=0 OR n%4=1 THEN due ELSE due/2 END,(ARRAY['cash','card','upi'])[1+n%3],'FGD1-receipt-'||n,own);
  END IF;
  IF r=0 THEN
   UPDATE enrollments SET status='completed' WHERE id=en;
   IF g<=7 THEN
    test_pass:=g<=5;
    INSERT INTO slots(kind,learner_id,enrollment_id,vehicle_id,starts_at,ends_at,status,result)
    VALUES('rto',lid,en,vid,d-1+time '13:00',d-1+time '14:00','completed',CASE WHEN test_pass THEN 'pass' ELSE 'fail' END);
    IF test_pass THEN
     INSERT INTO reviews(enrollment_id,offered_course_id,stars,feedback,submitted_at) SELECT en,id,4+g%2,'Helpful hill start practice',now() FROM courses WHERE name='Refresher';
     UPDATE learners SET licence_type='permanent' WHERE id=lid;
    END IF;
   END IF;
  ELSIF c.included>0 THEN
   t:=d+2+r/6+time '06:00'+(r%6)*interval '1 hour';
   IF n=11 THEN t:=t-interval '1 hour'; END IF;
   INSERT INTO slots(kind,learner_id,enrollment_id,instructor_id,vehicle_id,starts_at,ends_at,pickup_type)
   VALUES('lesson',lid,en,tid,vid,t,t+c.minutes*interval '1 minute','school') RETURNING id INTO sid;
   IF n=11 THEN sample:=sid; END IF;
  END IF;
 END LOOP;
 PERFORM set_config('fg.request','FGD1-bion',true);
 did:=record_bion(sample,trainers[2],'decline','Demo: maintain instructor continuity','{}','{}','demo-v1',bion_version(sample),'FGD1-scenario');
 SET CONSTRAINTS decision_guard IMMEDIATE;
 PERFORM set_config('fg.decision','',true),set_config('fg.request','FGD1-final',true);
 UPDATE notifications SET status='cancelled' WHERE destination LIKE 'FGD1-L%' AND status='pending';
 INSERT INTO operation_results(actor_id,scope,request_key,input_digest,result) VALUES(own,'demo.seed','FGD1','FGD1-v1',jsonb_build_object('enrollments',120,'decision_id',did));
 UPDATE users SET active=false WHERE id=own;
 IF (SELECT count(*) FROM learners WHERE phone LIKE 'FGD1-L%')<>150 OR
    (SELECT count(*) FROM bills WHERE bill_no LIKE 'FGD1-B%')<>120 THEN RAISE EXCEPTION 'Demo count mismatch'; END IF;
END $demo$;
COMMIT;
WITH people AS (SELECT id FROM public.learners WHERE phone LIKE 'FGD1-L%'),
es AS (SELECT id FROM public.enrollments WHERE learner_id IN (SELECT id FROM people))
SELECT (SELECT count(*) FROM public.enquiries WHERE learner_id IN (SELECT id FROM people)) AS enquiries,
(SELECT count(*) FROM es) AS enrolled,
(SELECT count(*) FROM public.slots WHERE enrollment_id IN (SELECT id FROM es)) AS slots,
(SELECT count(*) FROM public.bills WHERE enrollment_id IN (SELECT id FROM es)) AS bills,
(SELECT count(*) FROM public.bion_decisions WHERE request_key='FGD1-bion') AS bion,
(SELECT count(*) FROM public.audit_events WHERE request_id LIKE 'FGD1-%') AS audits,
(SELECT count(*) FROM public.notifications WHERE destination LIKE 'FGD1-L%' AND status='pending') AS pending_demo_sends;
