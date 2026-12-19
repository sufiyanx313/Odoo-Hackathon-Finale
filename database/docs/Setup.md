# FirstGear | Team handover

## Empty Neon database
1. Select the empty FirstGear database on the integration branch as migration owner. Use a trusted public schema with CREATE restricted to migration owners. Check that firstgear_app is absent or an ordinary non-owner without elevated memberships. INSTALL.sql reuses an existing role and never resets inherited privileges. The owner needs btree_gist and role creation privileges.
2. Run the entire INSTALL.sql once. It combines migrations in order in one transaction. Do not also run the component files or earlier packages. Expect 8 version rows, 28 tables, 13 views and four courses. No demo users. If the role is new set its password privately in Neon. Never commit connection strings.
3. Run CHECK.sql. Use the direct owner connection only for migrations. Give M2 a pooled firstgear_app connection for the correct branch through a private channel. Keep a clean schema-base branch and isolate dev-frontend, dev-backend and dev-database. Test a real runtime login before the handover.
4. On an empty demo copy of schema-base run seeds/10_team_seed.sql once. Use M2's password setup. On the same day run tests/15, 16 and 17 in order as the migration owner with permission to SET ROLE firstgear_app. 17 temporarily creates a test trigger inside a rollback transaction. The other suite (03 then 04 then 06) needs its own disposable fresh database with untouched sequences. Never combine the seeds.

## Demo days relative to seeding in Pune
- +2 at 07:00. Fifteen enquiries, nine car instructors and eleven free cars.
- +4 and +5 at 07:00. Report one breakdown of BION-7 before both days. BION-8 can take the first lesson. The next one remains stranded. Test 15 rolls this back.
- +10 at 08:15. Find learner phone bion-L4. A and B work 06:00 to noon. C has leave and J only teaches scooters. A/B start at 315/135 minutes, then 270/180. At 240 and 200 INR per hour the estimated difference is -3000 paise. M1 owns the simulation. Test 15 uses a fixed illustrative estimate.
- +12. RTO test in the practice car. All demo records are fictional.

## Integration
M2 should review backend/ and docs/INTERFACE.md. These are reference bindings, not running API routes. M1 owns ranking, thresholds and previews. All BION approvals use record_bion then the existing q.move exactly once in the same transaction. Never call the earlier bion_decide. Use serializable transactions with bounded retries across schedule writers.
Local PostgreSQL 19 checks included clean installs, both SQL fixture suites, runtime-role tests via SET ROLE, rollback injection, EXPLAIN and statement preparation. Neon, parallel clients, Node-to-Postgres execution, actual notification delivery and end-to-end API tests remain unverified.
