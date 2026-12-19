SELECT count(*) FILTER(WHERE table_type='BASE TABLE') tables,count(*) FILTER(WHERE table_type='VIEW') views,(SELECT count(*) FROM courses) courses FROM information_schema.tables WHERE table_schema='public';
SELECT rolname,rolcanlogin,rolsuper,rolcreaterole,rolcreatedb,has_schema_privilege(rolname,'public','CREATE') can_create,has_table_privilege(rolname,'audit_events','UPDATE,DELETE,TRUNCATE') unsafe_history FROM pg_roles WHERE rolname='firstgear_app';
SELECT * FROM schema_migrations ORDER BY version;
