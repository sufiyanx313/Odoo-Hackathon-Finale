BEGIN;
CREATE FUNCTION capture_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE a int:=nullif(current_setting('fg.actor',true),'')::int; d bigint:=nullif(current_setting('fg.decision',true),'')::bigint;
 k text:=coalesce(nullif(current_setting('fg.request',true),''),'tx-'||txid_current()); who text;
 j jsonb:=to_jsonb(NEW); p jsonb:=to_jsonb(OLD); b jsonb; f jsonb;
 why text:=nullif(current_setting('fg.reason',true),''); ver text;
 fields text[]:=string_to_array('id,slot_id,learner_id,enrollment_id,course_id,vehicle_id,instructor_id,user_id,question_id,attempt_id,role,active,stage,status,kind,result,amount,base,gst_pct,invoice_id,method,starts_at,ends_at,verified_by,score,taught_minutes,paid_by,decision,old_instructor_id,new_instructor_id,ll_issued,dl_number_present,follow_up_at,lost_at,resolved_at,due_on,send_at,sent_at,retries,claimed_at,gender,qualification,hourly_rate,pay_rate,preferred_time,wants_woman,licence_type,source,vehicle_type,pickup_type,pickup_verified_for,application_stage,ll_test_at,signed_at,paid_at,stars,category,pays_fees,started_at,ended_at,staff_id',',');
BEGIN
 IF TG_TABLE_NAME='bion_decisions' THEN d:=NEW.id; k:=NEW.request_key; a:=NEW.decided_by; END IF;
 IF d IS NOT NULL THEN SELECT reason,rule_version INTO why,ver FROM bion_decisions WHERE id=d; END IF;
 SELECT role INTO who FROM users WHERE id=a;
 IF TG_TABLE_NAME='notifications' OR pg_trigger_depth()>1 THEN who:='system'; END IF;
 SELECT jsonb_object_agg(key,value) INTO b FROM jsonb_each(p) WHERE key=ANY(fields) AND p->key IS DISTINCT FROM j->key;
 SELECT jsonb_object_agg(key,value) INTO f FROM jsonb_each(j) WHERE key=ANY(fields) AND p->key IS DISTINCT FROM j->key;
 INSERT INTO audit_events(decision_id,actor_id,actor_role,entity_type,entity_id,action,old_values,new_values,request_id,reason,rule_version)
 VALUES(d,a,coalesce(who,'system'),TG_TABLE_NAME,coalesce(j->>'id',j->>'slot_id',j->>'learner_id',j->>'enrollment_id',j->>'attempt_id')::bigint,
 CASE WHEN TG_TABLE_NAME='slots' AND p IS NOT NULL AND p->'instructor_id' IS DISTINCT FROM j->'instructor_id' THEN 'reassigned'
 WHEN TG_TABLE_NAME='bion_decisions' THEN j->>'decision' ELSE lower(TG_OP) END,b,f,k,why,ver);
 RETURN NEW;
END $$;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY string_to_array('users,learners,guardians,enquiries,documents,enrollments,instructors,shifts,vehicles,licence_cases,slots,skill_notes,attempts,vehicle_events,driving_log,invoices,invoice_items,payments,notifications,reviews,instructor_payouts,bion_decisions',',') LOOP
 EXECUTE format('CREATE TRIGGER audit_capture AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION capture_event()',t);
 END LOOP;
END $$;
CREATE FUNCTION record_bion(sid int,dest int,choice text,why text,before_data jsonb,after_data jsonb,rules text,expected text,digest text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE a int:=current_setting('fg.actor')::int; k text:=current_setting('fg.request'); s slots%ROWTYPE; did bigint;
BEGIN
 IF NOT EXISTS(SELECT FROM users WHERE id=a AND active AND role='owner') THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO STRICT s FROM slots WHERE id=sid FOR UPDATE;
 IF expected IS DISTINCT FROM bion_version(sid) OR s.status<>'booked' OR s.kind NOT IN ('lesson','extra','refresher') OR s.starts_at<clock_timestamp()+interval '3 hours' THEN RAISE EXCEPTION 'STALE_SCENARIO'; END IF;
 IF choice='approve' AND NOT EXISTS(SELECT FROM bion_candidates(sid) WHERE candidate=dest AND active AND qualified AND covered AND preference_ok AND NOT overlap_found AND pickup_ok AND vehicle_ok) THEN RAISE EXCEPTION 'STALE_SCENARIO'; END IF;
 INSERT INTO bion_decisions(slot_id,old_instructor_id,new_instructor_id,decided_by,decision,reason,before_metrics,after_metrics,rule_version,snapshot_version,request_key,response_data)
 VALUES(sid,s.instructor_id,dest,a,choice,why,before_data,after_data,rules,expected,k,jsonb_build_object('digest',digest,'slot_id',sid,'instructor_id',CASE WHEN choice='approve' THEN dest ELSE s.instructor_id END,'decision',choice,'start',s.starts_at,'end',s.ends_at,'vehicle',s.vehicle_id,'learner',s.learner_id));
 SELECT id INTO STRICT did FROM bion_decisions WHERE request_key=k;
 PERFORM set_config('fg.decision',did::text,true);
 RETURN did;
END $$;
CREATE FUNCTION verify_decision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM slots s WHERE s.id=NEW.slot_id AND s.status='booked' AND s.instructor_id=(NEW.response_data->>'instructor_id')::int AND s.starts_at=(NEW.response_data->>'start')::timestamptz AND s.ends_at=(NEW.response_data->>'end')::timestamptz AND s.vehicle_id=(NEW.response_data->>'vehicle')::int AND s.learner_id=(NEW.response_data->>'learner')::int)
 OR (SELECT count(*) FROM audit_events WHERE decision_id=NEW.id AND action='reassigned' AND entity_id=NEW.slot_id)<>(CASE WHEN NEW.decision='approve' THEN 1 ELSE 0 END)
 THEN RAISE EXCEPTION 'decision and slot mismatch'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER decision_guard AFTER INSERT ON bion_decisions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_decision();
COMMIT;
