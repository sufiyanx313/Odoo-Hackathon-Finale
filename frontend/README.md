# FirstGear frontend

## Six-role walkthrough

Run `node frontend/local-school.mjs` with Docker Desktop, postgres:16 and both npm dependency trees installed. Visit http://127.0.0.1:5175. Select a role to fill the demo phone number. Use the generated passwords in the ignored backend/.env.demo-accounts file. The launcher uses the new database/INSTALL.sql and seeds/10_team_seed.sql in a disposable instance. Keep the terminal open. Stopping it with Ctrl+C ends this local session. Restarting creates a new school and new passwords. Keep these credentials separate from the Neon site on port 5174.

## Connected mode

Follow the [local setup](../README.md). Leave VITE_USE_FIXTURES unset or false. The application sends phone and password to /auth/login, then obtains the account from /auth/me. The browser keeps the one-day token in an HttpOnly, SameSite=Strict cookie. Tabs on the same origin share a random cookie selector in localStorage. The selector alone cannot authenticate a request. Each tab verifies the account with /auth/me on reload. Signing out clears the shared selector, requests cookie removal and resets other open tabs. Learner searches wait for 250 ms of idle time and cancel superseded requests. Serve the UI and API on the same origin. Use HTTPS with the default Secure cookie setting. For local HTTP testing on loopback only, set SESSION_COOKIE_SECURE=false in the identity service and combined server. The backend must provision credentials for each role. An account can exist without a password or a learner link.

Use Ctrl+K for quick access. Office staff can select a course, enter a new enquiry, select an existing match if appropriate, and open its timeline. Progress opens the booking action. Confirmations and uploads use the existing ERP routes. The invoice display reads the returned tax, government, school, paid, total and outstanding fields. The profile menu supports display preferences, sign-out and owner creation of office accounts.

The M1 router at `backend/src/m1/workspace.cjs` adds scoped reads and a read-only what-if calculation under /api/v1/workspace. Its mounts are in the gateway, ERP and combined server. Deploy all three changes together. The selectors read up to 500 enquiries or invoices, 250 upcoming bookings, 50 inbox messages, 150 audit entries and the 20 latest events per vehicle. Report totals are server aggregates. Audit history displays metadata only. Staff can record payments and issue extras, manage fleet events and assign leave cover. Owners can record payouts. Entries record existing payments, without transferring funds. The notification worker is disabled for the local walkthrough. Live BION decisions remain separate. Signup creates a fresh learner only and never claims existing records by matching a phone number.

## BION

Suggested values come from the owner-only /workspace/suggestions query. The most requested active car package in the last 30 days supplies the course baseline. Open time is a grid estimate using simultaneous available instructor and dual-control vehicle counts over the next 30 days. It does not reserve resources or certify pickup, preferences, or remaining timetable coverage. Financial scenarios use rounded whole rupees. Proposed targets are explicitly stated assumptions. Skill scores are rounded averages of latest assessments, with Balance used when hill-start scores are unavailable. The shift review uses actual future morning bookings. The workload simulator packs counts into hypothetical consecutive 45-minute slots. No simulation writes to school records. Refresh data to repeat the query. Manual inputs are kept per scenario until sign-out.

## Verification

- Run `node --test backend/test/bion-engine/engine.test.cjs backend/test/bion-engine/growth.test.cjs` from the project root.
- Run `npm --prefix frontend run test:ui` for the explicit fixture suite, then `npm --prefix frontend run build`.
- The separate `node frontend/smoke.mjs` integration test needs desktop Chrome, Docker with postgres:16 and the checked-in database/INSTALL.sql. It creates a disposable database, runs the gateway on 5410, Identity and ERP on 5411 and 5412, and the UI on 5413. It uses generated test credentials. Its schema is not a substitute for Neon migration testing.

## Isolated fixture mode

For the original local walkthrough only, set VITE_USE_FIXTURES=true and VITE_BION_ENABLED=true. Keep this option off for live deployment.

Open `/`, select a role and sign in. The school clock is fixed at 08:00 IST on 9 January 2030. Use **Switch role** in the header to keep the current school state. Reloading clears the session. The role selector is for local walkthroughs only. It provides no identity verification or server-side protection.

## Walkthrough

1. Office → Enquiries. Create an enquiry, schedule a trial or enrol with sample files and a signature. The browser keeps document names and a signature in memory. It sends nothing to storage.
2. Instructor → Schedule. Complete Priya’s 07:00 lesson with skills and remarks. Switch to Parent or Learner to check her progress. The linked parent and learner always use Priya’s profile. The instructor uses Aarav’s timetable.
3. Learner → Schedule. Move the 14:00 booking or reserve another available slot. Try Practice quiz. The local question bank is illustrative. Connected mode uses server-side scoring.
4. Office → Licence. Record Sana’s previous test result. A failure exposes extra lessons and retesting. Only a practised car can be reserved.
5. Fleet manager → Fleet. Report a breakdown and inspect reassigned bookings. A fine can be matched against a completed driving interval.
6. Owner → Payroll and Reports. Inspect logged minutes, receipts, costs and exports. The amounts are for illustration. GST is included using the demo rate. No real money moves.

The fixture store in `portal/data.js` and in-memory mutations are scaffolding. These records are isolated from the connected mode. The Axios client in `api/client.js` is prepared for a memory token, 401/403 handling and per-operation retry keys. This mode sends no live ERP requests. Server-side transaction checks, document storage, notification delivery and durable history require M2/M3.

Choose **Scale with BION** for eight independent what-if examples. Inputs remain editable across tabs until reload. Fees → Review collections → Use school balance copies the current outstanding total into the scenario once. Other scenario data is illustrative and independent of the school ledger. Gross billings, assumed collections and contributions should not be added together.

Vite development and preview servers run a read-only calculator at `/__studio` via `studio.cjs`. Keep this local. A static file host alone cannot run the calculators. The seven growth models use whole rupees and integer inputs in `backend/src/bion-engine/growth.cjs`. The custom shift builds two consecutive morning schedules and runs the existing load-v1 engine with rates converted to paise. It does not make decisions on the original January 10 fixture. Shift review separately demonstrates that approval path.

Use Node 24 and npm in this directory. Install with `npm ci` and run `npm run dev`. Open `/owner/bion` or `/owner/audit`. Chrome is needed for `npm run test:ui`. Tests start their own Vite server on 127.0.0.1:5196. Run `npm run build` to verify production packaging.
