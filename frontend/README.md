# FirstGear owner demo

Use Node 24 and npm in this directory. Install with `npm ci` and run `npm run dev`. Open `/owner/bion` or `/owner/audit`. Chrome is needed for `npm run test:ui`. Tests start their own Vite server on 127.0.0.1:5196. Run `npm run build` to verify production packaging.

Development uses a fictional owner and a fixed two-instructor shift. Production demo routes are disabled unless both VITE_BION_ENABLED and VITE_USE_FIXTURES are true at build time. No login, HTTP adapter, persistent history or actual authorization is included. Never use the demo as an access control. The top menu switches test scenarios. Reset clears temporary decisions.

Choose a lesson or tap an eligible block. Preview changes the chart and timeline without recording an event. Keep the schedule to leave the preview, or provide a reason to record a demo approval or decline. Use the audit link to see linked events. The local event list uses incremental display in place of server cursors.

See [engine contract](../docs/bion/ENGINE.md) to regenerate fixtures. When integrating, replace the demo owner with the authenticated owner route, map M2's versioned responses and decimal currency, bind real dates and instructor IDs, handle authorization errors and loading, refresh on stale responses, reuse an idempotency key across retries and page through redacted audit events. The demo menu only simulates these scenarios.
