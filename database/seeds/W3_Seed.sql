-- W3 fixture for the shared Neon development branch only.
-- Creates a female car instructor, a scooter instructor, a vehicle and an open
-- enquiry for each trial type, with tomorrow's IST shifts. No bookings created.
-- Run once using firstgear_app. Existing records are preserved.
BEGIN;
SET LOCAL TIME ZONE 'Asia/Kolkata';
SET LOCAL search_path = public, pg_catalog;
SELECT set_config('fg.actor', '', true),
       set_config('fg.decision', '', true),
       set_config('fg.request', 'w3-demo-seed-' || txid_current()::text, true),
       set_config('fg.reason', 'W3 trial integration fixture', true);

DO $w3$
DECLARE
    trial_date date := current_date + 1;
    car_user int;
    scooter_user int;
    car_instructor int;
    scooter_instructor int;
    car_learner int;
    scooter_learner int;
    car_course int;
    scooter_course int;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('firstgear-w3-trial-fixture'));

    IF EXISTS (SELECT FROM users WHERE phone IN ('w3-demo-trainer-car','w3-demo-trainer-scooter'))
       OR EXISTS (SELECT FROM learners WHERE phone IN ('w3-demo-learner-car','w3-demo-learner-scooter'))
       OR EXISTS (SELECT FROM vehicles WHERE plate IN ('W3-DEMO-CAR','W3-DEMO-SCOOTER')) THEN
        RAISE EXCEPTION 'W3 fixture already exists. Run W3_Check.sql to find free slots.';
    END IF;

    SELECT id INTO STRICT car_course FROM courses
    WHERE name='Car Learner' AND active;
    SELECT id INTO STRICT scooter_course FROM courses
    WHERE name='Two-Wheeler' AND active;

    INSERT INTO users(full_name,phone,role)
    VALUES ('W3 Demo Car Instructor','w3-demo-trainer-car','instructor')
    RETURNING id INTO car_user;

    INSERT INTO users(full_name,phone,role)
    VALUES ('W3 Demo Scooter Instructor','w3-demo-trainer-scooter','instructor')
    RETURNING id INTO scooter_user;

    INSERT INTO instructors(user_id,gender,qualification,hourly_rate)
    VALUES (car_user,'female','car',200)
    RETURNING id INTO car_instructor;

    INSERT INTO instructors(user_id,gender,qualification,hourly_rate)
    VALUES (scooter_user,'male','scooter',200)
    RETURNING id INTO scooter_instructor;

    INSERT INTO shifts(instructor_id,starts_at,ends_at)
    VALUES (car_instructor,trial_date+time '08:00',trial_date+time '12:00'),
           (scooter_instructor,trial_date+time '09:00',trial_date+time '12:00');

    INSERT INTO vehicles(plate,label,vehicle_type,dual_control)
    VALUES ('W3-DEMO-CAR','W3 Demo Car','car',true),
           ('W3-DEMO-SCOOTER','W3 Demo Scooter','scooter',false);

    INSERT INTO learners(full_name,phone,preferred_time,wants_woman)
    VALUES ('W3 Demo Car Learner','w3-demo-learner-car',time '08:00',true)
    RETURNING id INTO car_learner;

    INSERT INTO learners(full_name,phone,preferred_time,wants_woman)
    VALUES ('W3 Demo Scooter Learner','w3-demo-learner-scooter',time '09:00',false)
    RETURNING id INTO scooter_learner;

    INSERT INTO enquiries(learner_id,course_id,vehicle_type,source,notes)
    VALUES (car_learner,car_course,'car','call','W3 demo: 45 minute trial, female instructor requested'),
           (scooter_learner,scooter_course,'scooter','call','W3 demo: 30 minute trial');
END
$w3$;
COMMIT;

SELECT e.id AS enquiry_id,e.vehicle_type,l.wants_woman
FROM public.enquiries e JOIN public.learners l ON l.id=e.learner_id
WHERE l.phone IN ('w3-demo-learner-car','w3-demo-learner-scooter')
ORDER BY e.vehicle_type;
