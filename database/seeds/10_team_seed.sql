-- Disposable database only. Independent of the original demo.
BEGIN;
SET LOCAL TIME ZONE 'Asia/Kolkata';
DO $$
DECLARE trainers int[]:='{}'; cars int[]:='{}'; uid int; iid int; lid int; eid int; vid int; t timestamptz; d date:=current_date+10;
BEGIN
 INSERT INTO users(full_name,phone,role) VALUES('BION Owner','bion-owner','owner');
 FOR n IN 1..10 LOOP
 INSERT INTO users(full_name,phone,role) VALUES('BION '||chr(64+n),'bion-'||n,'instructor') RETURNING id INTO uid;
 INSERT INTO instructors(user_id,gender,qualification,hourly_rate) VALUES(uid,'female',CASE WHEN n=10 THEN 'scooter' ELSE 'car' END,CASE WHEN n=1 THEN 240 ELSE 200 END) RETURNING id INTO iid;
 trainers:=array_append(trainers,iid);
 INSERT INTO shifts(instructor_id,starts_at,ends_at) VALUES(iid,d+time '06:00',d+time '12:00');
 END LOOP;
 INSERT INTO shifts(instructor_id,starts_at,ends_at)
 SELECT i.id,current_date+z+h,current_date+z+h+interval '6 hours' FROM instructors i CROSS JOIN generate_series(1,14) z CROSS JOIN (VALUES(time '06:00'),(time '14:00')) f(h)
 WHERE i.id=ANY(trainers) AND NOT(z=10 AND h=time '06:00');
 INSERT INTO vehicles(plate,label,vehicle_type) SELECT 'SC-'||z,'Scooter '||z,'scooter' FROM generate_series(1,6) z;
 INSERT INTO slots(kind,instructor_id,starts_at,ends_at) VALUES('leave',trainers[3],d+time '08:00',d+time '08:30');
 FOR n IN 1..12 LOOP
 INSERT INTO vehicles(plate,label,vehicle_type,dual_control) VALUES('BION-'||n,'BION Car '||n,'car',true) RETURNING id INTO vid;
 cars:=array_append(cars,vid);
 END LOOP;
 INSERT INTO slots(kind,vehicle_id,starts_at,ends_at) VALUES('garage',cars[12],current_date+2+time '06:00',current_date+2+time '12:00');
 FOR n IN 1..10 LOOP
 INSERT INTO learners(full_name,phone) VALUES('BION student '||n,'bion-L'||n) RETURNING id INTO lid;
 INSERT INTO enrollments(learner_id,course_id) VALUES(lid,(SELECT id FROM courses WHERE name='Car Learner')) RETURNING id INTO eid;
 iid:=CASE WHEN n<=7 THEN 1 ELSE 2 END;
 t:=d+time '06:00'+interval '45 minutes'*(CASE WHEN n<=7 THEN n-1 ELSE n-8 END);
 INSERT INTO slots(kind,instructor_id,vehicle_id,learner_id,enrollment_id,starts_at,ends_at,pickup_type)
 VALUES('lesson',trainers[iid],cars[iid],lid,eid,t,t+interval '45 minutes','school');
 END LOOP;

 INSERT INTO users(full_name,phone,role) SELECT 'Demo '||x,'demo-'||x,x FROM unnest(ARRAY['office','fleet','parent','learner']) x;
 SELECT id INTO lid FROM learners WHERE phone='bion-L1';
 UPDATE learners SET user_id=(SELECT id FROM users WHERE role='learner' LIMIT 1),phone='demo-learner',licence_type='learner' WHERE id=lid;
 INSERT INTO guardians SELECT lid,id,'parent',true FROM users WHERE role='parent' LIMIT 1;
 SELECT id INTO eid FROM enrollments WHERE learner_id=lid;
 INSERT INTO shifts(instructor_id,starts_at,ends_at) VALUES(trainers[1],current_date-1+time '06:00',current_date-1+time '12:00');
 INSERT INTO slots(kind,learner_id,enrollment_id,vehicle_id,instructor_id,starts_at,ends_at,status,taught_minutes) VALUES('lesson',lid,eid,cars[7],trainers[1],current_date-1+time '07:00',current_date-1+time '07:45','completed',45);
 INSERT INTO licence_cases(enrollment_id,stage,ll_issued) VALUES(eid,'ll_issued',current_date-35);
 INSERT INTO slots(kind,learner_id,enrollment_id,vehicle_id,starts_at,ends_at) VALUES('rto',lid,eid,cars[7],current_date+12+time '09:00',current_date+12+time '10:00');
 FOR n IN 1..15 LOOP
 INSERT INTO learners(full_name,phone,preferred_time) VALUES('Rush '||n,'rush-'||n,'07:00') RETURNING id INTO lid;
 INSERT INTO enquiries(learner_id,vehicle_type,source,notes,follow_up_at) VALUES(lid,'car','call','07:00 request '||n,current_date+2+time '07:00');
 END LOOP;
 FOR n IN 4..5 LOOP
 t:=current_date+n+time '07:00';
 INSERT INTO slots(kind,learner_id,enrollment_id,instructor_id,vehicle_id,starts_at,ends_at,pickup_type)
 SELECT 'lesson',learner_id,id,trainers[1],cars[7],t,t+interval '45 minutes','school' FROM enrollments WHERE id=eid;
 INSERT INTO slots(kind,vehicle_id,starts_at,ends_at) SELECT 'garage',v,t,t+interval '1 hour' FROM unnest(cars) v WHERE v<>cars[7] AND (n=5 OR v<>cars[8]);
 END LOOP;
END $$;
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Stop sign shape','["Octagon", "Circle"]',0);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','School zone','["Speed up", "Slow down"]',1);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Red signal','["Stop", "Accelerate"]',0);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Zebra crossing','["Parking", "Pedestrians"]',1);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Before changing lanes','["Check mirrors and blind spots", "Turn immediately"]',0);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Ambulance approaching','["Race ahead", "Give way safely"]',1);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Slippery road','["Increase following distance", "Brake sharply"]',0);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Helmet strap','["Leave loose", "Fasten it"]',1);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Before reversing','["Check surroundings", "Ignore mirrors"]',0);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Night glare','["Use high beam", "Dip headlights"]',1);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','No entry sign','["Do not enter", "Enter quickly"]',0);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Seat belt','["Skip for short trips", "Fasten before moving"]',1);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Fog','["Low beams", "High beams"]',0);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Phone call','["Text while driving", "Pull over safely"]',1);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Blind curve','["Slow down", "Overtake"]',0);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Tyre pressure','["Ignore", "Check regularly"]',1);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Rail crossing gate closed','["Wait", "Drive around"]',0);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Wet brakes','["Accelerate", "Test gently when safe"]',1);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Lane change','["Signal first", "Never signal"]',0);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Practice','Fatigue','["Keep driving", "Rest safely"]',1);
SELECT * FROM bion_load(current_date+10);
COMMIT;
