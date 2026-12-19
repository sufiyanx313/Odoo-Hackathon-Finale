# FirstGear school and BION demo

Open `/` for the school workspace. Its January 9 log is in memory. Create and contact an enquiry, enrol the learner, book or complete a lesson, edit learner records, record an instalment or move bookings when a vehicle fails. This is a local UI prototype. It does not collect real payments, send messages, verify documents or enforce the complete ERP scheduling policy.

Choose **Scale with BION** for eight independent what-if examples. Inputs remain editable across tabs until reload. Fees → Review collections → Use school balance copies the current outstanding total into the scenario once. Other scenario data is illustrative and independent of the school ledger. Gross billings, assumed collections and contributions should not be added together.

Vite development and preview servers run a read-only calculator at `/__studio` via `studio.cjs`. Keep this local. A static file host alone cannot run the calculators. The seven growth models use whole rupees and integer inputs in `backend/src/bion-engine/growth.cjs`. The custom shift builds two consecutive morning schedules and runs the existing load-v1 engine with rates converted to paise. It does not make decisions on the original January 10 fixture. Shift review separately demonstrates that approval path.

Use Node 24 and npm in this directory. Install with `npm ci` and run `npm run dev`. Open `/owner/bion` or `/owner/audit`. Chrome is needed for `npm run test:ui`. Tests start their own Vite server on 127.0.0.1:5196. Run `npm run build` to verify production packaging.

Development uses a fictional owner and a fixed two-instructor shift. Production demo routes are disabled unless both VITE_BION_ENABLED and VITE_USE_FIXTURES are true at build time. No login, HTTP adapter, persistent history or actual authorization is included. Never use the demo as an access control. The top menu switches test scenarios. Reset clears temporary decisions.

Choose a lesson or tap an eligible block. Preview changes the chart and timeline without recording an event. Keep the schedule to leave the preview, or provide a reason to record a demo approval or decline. Use the audit link to see linked events. The local event list uses incremental display in place of server cursors.

See [engine contract](../docs/bion/ENGINE.md) to regenerate fixtures. When integrating, replace the demo owner with the authenticated owner route, map M2's versioned responses and decimal currency, bind real dates and instructor IDs, handle authorization errors and loading, refresh on stale responses, reuse an idempotency key across retries and page through redacted audit events. The demo menu only simulates these scenarios.
