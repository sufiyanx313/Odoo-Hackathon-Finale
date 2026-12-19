-- Optional fictional data. Only in a fresh demo branch. Run once.
BEGIN;
SET LOCAL TIME ZONE 'Asia/Kolkata';
INSERT INTO users(full_name,phone,role) VALUES ('Demo Office','demo01','office'),('Demo Trainer','demo02','instructor'),('Demo Parent','demo03','parent'),('Demo Learner','demo04','learner'),('Demo Owner','demo05','owner');
INSERT INTO learners(full_name,phone,user_id,pickup_address,licence_type) VALUES ('Demo Learner','demo04',4,'Pune','learner'),('Trial Lead','demo06',NULL,NULL,'none');
INSERT INTO guardians VALUES (1,3,'parent',true);
INSERT INTO enquiries(learner_id,course_id,vehicle_type,source) VALUES (1,3,'car','call'),(2,1,'scooter','whatsapp');
INSERT INTO enrollments(learner_id,course_id,enquiry_id) VALUES(1,3,1);
INSERT INTO instructors(user_id,gender,qualification,hourly_rate) VALUES(2,'female','both',200);
INSERT INTO shifts(instructor_id,starts_at,ends_at)
SELECT 1,current_date+n+time '06:00',current_date+n+time '12:00' FROM generate_series(-1,7) AS g(n);
INSERT INTO vehicles(plate,label,vehicle_type,dual_control,manager_id) VALUES ('DEMO-07','Car 7','car',true,1),('DEMO-08','Car 8','car',true,1),('DEMO-S1','Scooter 1','scooter',false,1);
INSERT INTO slots(kind,learner_id,enrollment_id,instructor_id,vehicle_id,starts_at,ends_at,status,taught_minutes)
VALUES ('lesson',1,1,1,1,current_date-1+time '07:00',current_date-1+time '07:45','completed',45),
('lesson',1,1,1,1,current_date+1+time '07:00',current_date+1+time '07:45','booked',NULL);
INSERT INTO slots(kind,learner_id,enquiry_id,instructor_id,vehicle_id,starts_at,ends_at)
VALUES ('trial',2,2,1,3,current_date+1+time '08:00',current_date+1+time '08:30');
INSERT INTO skill_notes VALUES(1,'Steering',4,'Smooth turns'),(1,'Hill start',2,'Repeat next time');
INSERT INTO licence_cases(enrollment_id,stage,ll_issued) VALUES(1,'ll_issued',current_date-35);
INSERT INTO driving_log(vehicle_id,slot_id,learner_id,started_at,ended_at) SELECT 1,1,1,starts_at,ends_at FROM slots WHERE id=1;
INSERT INTO vehicle_events(vehicle_id,kind,occurred_at,amount,due_on) VALUES
(1,'fuel',now(),900,NULL),(1,'fine',current_date-1+time '07:20',500,NULL),(3,'insurance',now(),0,current_date+7);
INSERT INTO questions(topic,prompt,options,correct_index) VALUES('Signs','Which shape is a stop sign?','["Circle","Octagon","Triangle"]',1);
INSERT INTO attempts(learner_id,threshold) VALUES(1,80);
INSERT INTO answers VALUES(1,1,1);
INSERT INTO invoices(enrollment_id,bill_no,due_on) VALUES(1,'DEMO-001',current_date+7);
-- Fictional inclusive tax split for arithmetic testing only.
INSERT INTO invoice_items(invoice_id,category,description,base,gst_pct) VALUES
(1,'course','Car + Licence demo part 1',4449.15,18),(1,'course','Car + Licence demo part 2',4449.15,18),(1,'government','Example government fee',500,0);
SELECT take_payment(1,5500,'upi','demo-001',1);
COMMIT;
