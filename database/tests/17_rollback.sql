BEGIN;
CREATE FUNCTION test_block_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'simulated failure'; END $$;
CREATE TRIGGER test_block BEFORE INSERT ON audit_events FOR EACH ROW WHEN (NEW.entity_type='slots') EXECUTE FUNCTION test_block_audit();
SET LOCAL ROLE firstgear_app;
DO $$
DECLARE s slots%ROWTYPE; b int; n int; own int;
BEGIN
 SELECT z.* INTO STRICT s FROM slots z JOIN learners l ON l.id=z.learner_id WHERE l.phone='bion-L4';
 SELECT id INTO own FROM users WHERE phone='bion-owner';
 SELECT i.id INTO b FROM instructors i JOIN users u ON u.id=i.user_id WHERE u.phone='bion-2';
 SELECT count(*) INTO n FROM notifications;
 PERFORM set_config('fg.actor',own::text,true); PERFORM set_config('fg.request','audit-failure',true);
 BEGIN
 PERFORM record_bion(s.id,b,'approve','balance','{}','{}','v1',bion_version(s.id),'test');
 UPDATE slots SET instructor_id=b WHERE id=s.id;
 RAISE EXCEPTION 'expected failure';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'simulated failure' THEN RAISE; END IF; END;
 IF EXISTS(SELECT FROM bion_decisions WHERE request_key='audit-failure') OR EXISTS(SELECT FROM audit_events WHERE request_id='audit-failure') OR n<>(SELECT count(*) FROM notifications) OR (SELECT instructor_id FROM slots WHERE id=s.id)<>s.instructor_id THEN RAISE EXCEPTION 'rollback failed'; END IF;
END $$;
SELECT 'PASS rollback';
ROLLBACK;
