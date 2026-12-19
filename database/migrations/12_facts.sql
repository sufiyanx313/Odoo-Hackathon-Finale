BEGIN;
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
COMMIT;