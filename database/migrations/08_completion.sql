BEGIN;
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
COMMIT;