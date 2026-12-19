BEGIN;
DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='firstgear_app') THEN CREATE ROLE firstgear_app LOGIN; END IF; END $$;
GRANT USAGE ON SCHEMA public TO firstgear_app;
GRANT SELECT ON users,learners,guardians,courses,enquiries,documents,enrollments,instructors,shifts,vehicles,licence_cases,slots,skill_notes,questions,attempts,answers,vehicle_events,driving_log,invoices,invoice_items,payments,notifications,reviews,instructor_payouts,bion_decisions,audit_events,operation_results,course_balance,bills,quiz_scores,fine_trace,licence_tracker,instructor_dues,session_counts,rto_attempts,readiness,unbilled_lessons,stranded,due_tasks,learner_inbox TO firstgear_app;
GRANT INSERT,UPDATE ON users,learners,guardians,enquiries,documents,enrollments,instructors,shifts,vehicles,licence_cases,slots,skill_notes,vehicle_events,driving_log,notifications,reviews TO firstgear_app;
GRANT INSERT ON invoices,invoice_items,payments,attempts,answers,questions,instructor_payouts,operation_results TO firstgear_app;
GRANT USAGE ON SEQUENCE users_id_seq,learners_id_seq,enquiries_id_seq,documents_id_seq,enrollments_id_seq,instructors_id_seq,shifts_id_seq,vehicles_id_seq,licence_cases_id_seq,slots_id_seq,questions_id_seq,attempts_id_seq,vehicle_events_id_seq,driving_log_id_seq,invoices_id_seq,invoice_items_id_seq,payments_id_seq,notifications_id_seq,notice_revision TO firstgear_app;
ALTER FUNCTION take_payment(int,numeric,text,text,int) SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp;
ALTER FUNCTION verify_line() SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp;
DO $$
DECLARE f regprocedure;
BEGIN
 FOR f IN SELECT oid::regprocedure FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('record_bion','take_payment','replace_car','queue_due','bion_load','bion_version','bion_candidates','capture_event','verify_line') LOOP
 EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC',f);
 IF f::text NOT LIKE 'capture_event%' AND f::text NOT LIKE 'verify_line%' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO firstgear_app',f); END IF;
 END LOOP;
END $$;
INSERT INTO schema_migrations(version) VALUES('01'),('02'),('05'),('08'),('11'),('12'),('13'),('14');
COMMIT;
