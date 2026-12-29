# FirstGear PostgreSQL database

The schema contains 28 tables and 13 views. It supports learner intake, course enrolment, scheduling, instructor progress notes, RTO tracking, fleet operations, payments, reporting, BION decisions and audit history.

## Install and verify

1. Use an empty PostgreSQL database or an empty Neon branch. The migration owner needs permission to install btree_gist and provision firstgear_app.
2. Run [INSTALL.sql](INSTALL.sql) once. It includes the eight ordered migrations and the four course definitions. Skip installation on an existing FirstGear deployment.
3. Apply [18_auth_recovery.sql](migrations/18_auth_recovery.sql) for the current application. On an existing FirstGear database, apply this migration directly after checking the existing schema. It adds sessions, recovery jobs and rate limits and leaves school records intact. Run [CHECK.sql](CHECK.sql) afterwards. Expect 31 tables, 13 views, four courses and nine migration records.
4. Configure the app role password privately and supply DATABASE_URL through the backend environment. Keep credentials and database dumps outside Git.

## Reference

- [Setup and test scenarios](docs/Setup.md) describes the original handover. Paths are relative to this database directory.
- [Entity relationships](docs/FirstGear_28_Tables.dbml) can be imported into dbdiagram.io.
- [Backend interface](docs/INTERFACE.md) describes parameters, transaction rules and error handling. The backend folder here contains reference queries and Node.js helpers for the API team.
- [Migrations](migrations/) contain the individual scripts bundled in the installer.

## Optional synthetic data

Use disposable development databases with outbound jobs paused. Choose a scenario before running the seed. The scripts do not contain real learner data or login passwords.

| Scenario | Files and expected outcome |
|---|---|
| School demo | Run seeds/FirstGear_Demo.sql for 150 enquiries, 120 enrolments, 479 slots and 120 bills. The script skips a repeat run using the FGD1 marker. Document paths are placeholders. |
| W3 trials | Run seeds/W3_Seed.sql once, then tests/W3_Check.sql to find candidate slots. Book through the gateway and verify the request ID in audit_events. |
| BION tests | On a fresh install, use seeds/10_team_seed.sql and tests 15 through 17 in order. |
| Core tests | On another fresh install, use tests 03, 04 and 06 in order. |

The original numbered test suites assume separate clean databases. Keep their fixtures separate from the school demo. Test timestamps use Asia/Kolkata.
