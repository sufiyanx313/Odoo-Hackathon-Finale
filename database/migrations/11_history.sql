BEGIN;
ALTER TABLE slots ADD COLUMN pickup_type text NOT NULL DEFAULT 'unknown' CHECK(pickup_type IN ('school','home','unknown')),
 ADD COLUMN pickup_verified_for int REFERENCES instructors,
 ADD COLUMN pickup_checked_at timestamptz;
CREATE FUNCTION reset_pickup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.starts_at,NEW.ends_at,NEW.pickup_address,NEW.pickup_type,NEW.vehicle_id,NEW.instructor_id)
 IS DISTINCT FROM (OLD.starts_at,OLD.ends_at,OLD.pickup_address,OLD.pickup_type,OLD.vehicle_id,OLD.instructor_id)
 THEN NEW.pickup_verified_for:=NULL; NEW.pickup_checked_at:=NULL;
 ELSIF NEW.pickup_verified_for IS DISTINCT FROM OLD.pickup_verified_for THEN
 NEW.pickup_checked_at:=CASE WHEN NEW.pickup_verified_for IS NOT NULL THEN clock_timestamp() END;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pickup_reset BEFORE UPDATE ON slots FOR EACH ROW EXECUTE FUNCTION reset_pickup();
CREATE TABLE bion_decisions(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,slot_id int NOT NULL REFERENCES slots,
 old_instructor_id int NOT NULL REFERENCES instructors,new_instructor_id int NOT NULL REFERENCES instructors,
 decided_by int NOT NULL REFERENCES users, decision text NOT NULL CHECK(decision IN ('approve','decline')),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
 before_metrics jsonb NOT NULL,after_metrics jsonb NOT NULL,rule_version text NOT NULL,
 snapshot_version text NOT NULL,request_key text UNIQUE NOT NULL CHECK(length(trim(request_key)) BETWEEN 1 AND 128),
 response_data jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(old_instructor_id<>new_instructor_id));
CREATE TABLE audit_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,decision_id bigint REFERENCES bion_decisions,
 actor_id int REFERENCES users,actor_role text NOT NULL,entity_type text NOT NULL,entity_id bigint NOT NULL,
 action text NOT NULL,old_values jsonb,new_values jsonb,request_id text NOT NULL, reason text,rule_version text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX audit_link ON audit_events(decision_id,id);
CREATE INDEX audit_actor ON audit_events(actor_id,created_at DESC);
CREATE INDEX audit_entity ON audit_events(entity_type,entity_id,created_at DESC);
CREATE INDEX audit_action ON audit_events(action,created_at DESC);
CREATE INDEX audit_time ON audit_events(created_at DESC,id DESC);
CREATE FUNCTION history_locked() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'append only' USING ERRCODE='42501'; END $$;
CREATE TRIGGER freeze_decisions BEFORE UPDATE OR DELETE OR TRUNCATE ON bion_decisions FOR EACH STATEMENT EXECUTE FUNCTION history_locked();
CREATE TRIGGER freeze_events BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_events FOR EACH STATEMENT EXECUTE FUNCTION history_locked();
CREATE INDEX audit_request ON audit_events(request_id);
ALTER TABLE notifications ADD COLUMN claimed_at timestamptz;
CREATE TABLE schema_migrations(version text PRIMARY KEY, applied_at timestamptz DEFAULT now());
CREATE TABLE operation_results(actor_id int REFERENCES users,scope text,request_key text,input_digest text NOT NULL,result jsonb NOT NULL,created_at timestamptz DEFAULT now(),PRIMARY KEY(actor_id,scope,request_key));
CREATE VIEW learner_inbox AS SELECT n.id,l.user_id,n.kind,n.body,n.sent_at,n.slot_id FROM notifications n LEFT JOIN slots s ON s.id=n.slot_id JOIN learners l ON l.id=s.learner_id WHERE n.status='sent' AND l.user_id IS NOT NULL AND (n.recipient_id=l.user_id OR (n.recipient_id IS NULL AND n.destination=l.phone));
COMMIT;
