# FirstGear production-readiness report

The implementation is on `production-readiness` and builds on the integrated FirstGear revision `4344251`. The application uses the existing six roles, phone login, Express API, React/Vite client, and PostgreSQL rules. Database changes were exercised on disposable local databases. Release and hosted staging approval are pending.

## Changes delivered

| Area | Behavior |
| --- | --- |
| Sessions and authorization | JWT expiry, issuer, and audience are verified. Each session has a database record, so sign-out revokes the token and a password reset revokes every session. Role and resource checks continue to use the current database account. Existing sessions require fresh sign-in at cutover. |
| Recovery | Added forgot/reset screens, bcrypt password updates, hashed single-use 30-minute tokens, shared rate limits, and a restart-safe delivery queue. The school verifies recovery addresses before enabling them. |
| Browser security | Cookie-authenticated writes require an approved origin and a matching session selector. The deployment uses same-origin requests, Secure/HttpOnly/SameSite=Strict cookies, and HTTPS security headers. Shared IP budgets use the configured ingress hop count. |
| Responsive interface | Added a keyboard-accessible mobile drawer, adjusted touch targets and form sizing, and made narrow panels scroll internally. The login page surfaces expired sessions and incomplete sign-out. |
| Workflow fixes | Invalid enquiry calendar dates are rejected before SQL executes. Enquiry authorization is confined to its own paths. Missing API routes and invalid JSON return structured errors. |
| Documents and hosting | Added private S3-compatible uploads and staff-authorized streamed downloads. The backend can serve the compiled SPA, handle deep links, and report database readiness. The Render Blueprint uses one free web service. |

## Verification

- Backend syntax check, Vite production build, 36 Node tests on Node 24, and npm audits passed. npm reported zero known advisories. A tracked-file credential-pattern scan found only synthetic local test connection strings. The existing local environment file is ignored.
- PostgreSQL 17 core and BION SQL suites passed. Migration 18 was applied twice on the same test database to verify a safe retry. The recovery test exercised concurrent token consumption, session revocation, retry leases, origin rejection, cookie flags and protection of the rate-limit bucket against spoofed leftmost forwarding values.
- Connected browser smoke passed through both the split gateway and the combined server. It covered all six role dashboards at 320, 375, 430, 768, 1024 and 1440 pixels, cross-tab sign-out, authenticated file upload and download, denied cross-account access, and school workflows including billing, scheduling, lesson progress, fleet, licence processing, RTO results and reviews.
- Playwright finished with 11 passes and one intentional duplicate skip. The recovery browser test covers all six viewports in one run, including opening a reset link with a stale session selector. Local YAML parsing passed and the Render startup guard rejected an insecure origin.
- The S3 adapter was tested with a mock client and a local legacy file. The hosted R2, Resend, Neon, and Render integrations require credentials and approval to execute. Docker-based PostgreSQL 16 testing was unavailable, so the connected tests used a fresh loopback PostgreSQL 17 instance. Actual Render ingress IP handling and a live reset-email delivery are staging acceptance checks.

## Release inputs

Apply [migration 18](../database/migrations/18_auth_recovery.sql) to an existing FirstGear schema before starting the new backend. On a fresh database, apply the base installer first. Retain a backup and preserve object storage keys when migrating existing documents.

Required Render settings are the app-role `DATABASE_URL`, `JWT_SECRET`, and exact HTTPS `APP_ORIGIN`. The Blueprint sets the Node runtime, web bind address, same-origin frontend serving and expected proxy hop count. Recovery needs `RESET_TOKEN_SECRET`, `RESEND_API_KEY`, and `EMAIL_FROM`. Persistent document uploads need the `DOCUMENT_S3_*` bucket settings. See the [environment example](../backend/.env.example) and the step-by-step [Render guide](../README.md#render-portfolio-deployment) for the full inventory, setup, smoke checks, and rollback.

## File inventory

- Backend data and middleware — `db/auth-read.cjs`, `db/db.cjs`, and `middleware/{apiErrors,apiSecurity,browserSession,requireAuth}.js`.
- Backend routes and app entry points — `routes/{enquiries,enrollments,identity}.js`, `server.js`, and `services/{document-storage,erp,gateway,identity}.js`.
- Backend auth, scripts and tests — `security/{auth-limits,deployment,password-recovery,sessions}.js`, `scripts/{check-syntax,verify-recovery-email}.cjs`, `test/{apiSecurity,document-storage,recovery}.test.cjs`, and the backend package manifest, lockfile and environment example.
- Frontend — `index.html`, `local-school.mjs`, `smoke.mjs`, `vite.config.js`, `src/live/{Live,Recovery}.jsx`, `src/live/live.css`, `src/portal/Access.jsx`, and `tests/recovery.spec.js`.
- Database and deployment — migration 18, `database/README.md`, `render.yaml`, the root README, root `.gitignore`, and this report.
