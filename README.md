# FirstGear

The default UI uses the school API. Sign in with an active school account. The six-role selector is available separately for fixture tests.

Use Node 24. Run `npm ci --prefix backend` and `npm ci --prefix frontend`. Copy [the backend environment example](backend/.env.example) to the ignored `backend/.env` and configure your development PostgreSQL connection and JWT secret. On a fresh database, apply `database/INSTALL.sql` followed by `database/migrations/18_auth_recovery.sql`. On an existing FirstGear database, apply only migration 18 as the database owner after verifying the baseline. Set `SESSION_COOKIE_SECURE=false` for the loopback HTTP walkthrough. Secure cookies are enabled by default.

Run these in separate terminals from the project root.

```sh
npm --prefix backend run start:identity
npm --prefix backend run start:erp
npm --prefix backend run start:gateway
npm --prefix frontend run dev -- --host 127.0.0.1 --port 5174
```

Vite proxies `/api` to the gateway on port 4000. Set `FIRSTGEAR_DEV_API_URL` to override the development upstream. Identity and ERP use ports 4001 and 4002. Redis is optional for course caching. For a local production build, run `npm run build --prefix frontend`, set `SERVE_FRONTEND=true`, and use `npm start --prefix backend` for the SPA and API on one origin.

See [the integration notes](frontend/README.md), [API examples](backend/LESSONS.md) and [BION engine contract](docs/bion/ENGINE.md).

## Local review

With Docker Desktop running and dependencies installed, run `node frontend/local-school.mjs`. Open http://127.0.0.1:5175 and use the temporary accounts in the ignored backend/.env.demo-accounts file. This starts a fresh PostgreSQL school with the notification worker disabled. Stop with Ctrl+C.

Run `npm run build --prefix backend` for the API syntax check, `npm test --prefix backend` for the Node tests, and `npm run test:ui --prefix frontend` for the browser suite. To test recovery with PostgreSQL, point `FIRSTGEAR_AUTH_TEST_DATABASE_URL` at a fresh, migrated loopback database named `firstgear_test_*` using the application role. Run `node frontend/smoke.mjs` for the connected workflow suite. It defaults to a disposable Docker database. A fresh empty loopback database named `firstgear_test_*` can be supplied through `FIRSTGEAR_SMOKE_DATABASE_URL`. Set `FIRSTGEAR_SMOKE_COMBINED=true` after building the frontend to test the combined server instead of the gateway.

## Render portfolio deployment

See the [production-readiness report](docs/production-readiness.md) for the implementation, test results, and staging checks.

The release configuration is one [free Render web service](https://render.com/docs/free), [Neon PostgreSQL](https://neon.com/docs/introduction/plans), and optional Resend and private Cloudflare R2. Use synthetic learner records and documents for a public portfolio. Free Render instances can sleep, so the first request and queued email can be delayed. Persistent R2 Standard storage has a free allowance and bills overages. Confirm usage limits before enabling real uploads. Cloudinary supports authenticated assets and signed private downloads, but its delivery settings differ for images, raw files and PDFs. FirstGear uses one private S3-compatible bucket for all document types, with downloads authorized by the school API. [R2 pricing](https://developers.cloudflare.com/r2/pricing/) · [Cloudinary access controls](https://cloudinary.com/documentation/control_access_to_media)

1. On a disposable Neon branch, save a backup and use the **direct owner connection** to run the SQL files with `psql -v ON_ERROR_STOP=1`. For a fresh branch, apply `database/INSTALL.sql` then `database/migrations/18_auth_recovery.sql`. For an existing baseline, run `database/CHECK.sql` and apply only migration 18. Verify the new migration record, four courses and the `firstgear_app` grants. Keep the owner connection out of the Render environment. [Neon connection pooling](https://neon.com/docs/connect/connection-pooling)
2. Set a password for `firstgear_app` and use its pooled, TLS-verified Neon URL as `DATABASE_URL`. Use the standard TCP driver for Render. Keep the existing development database and its records separate from the portfolio branch.
3. In Render, use a free Node Web Service on the approved release branch. Use the repo root and [render.yaml](render.yaml) settings. The build command installs both lockfiles and builds Vite. The start command is `npm start --prefix backend`. The SPA and API share the same HTTPS origin. Set `APP_ORIGIN` to that exact public origin, with no trailing slash. Add a generated `JWT_SECRET` with at least 32 random bytes. Use `API_HOST=0.0.0.0` and Render's injected `PORT`. Disable automatic deploys until release approval.
4. Configure private storage if uploads are part of the demo. Create a private R2 Standard bucket and a bucket-scoped Object Read & Write token. Keep public access disabled. Set `DOCUMENT_S3_BUCKET`, `DOCUMENT_S3_ENDPOINT`, `DOCUMENT_S3_ACCESS_KEY_ID`, and `DOCUMENT_S3_SECRET_ACCESS_KEY`. `DOCUMENT_S3_REGION` defaults to `auto` for R2. Other S3-compatible providers must support conditional object writes. To migrate old disk files, copy their bytes into the bucket under the exact `documents.storage_key` values and verify downloads before switching traffic. Preserve the source files and DB rows. [R2 authentication](https://developers.cloudflare.com/r2/api/tokens/)
5. For email recovery set `RESET_TOKEN_SECRET` to a separate random secret of at least 32 bytes, `RESEND_API_KEY` to a sending-only key, and `EMAIL_FROM` to a verified sender. Disable click tracking for recovery mail. After independently verifying an account's recovery email, pass the address on stdin to `node backend/src/scripts/verify-recovery-email.cjs <phone> --confirmed`. Use a verified synthetic account for the staging mail test. Accounts without a verified address use the school office for assistance. [Resend API key permissions](https://resend.com/docs/dashboard/api-keys/permissions)
6. Deploy a staging instance only after approval. Check `/api/v1/health` and `/api/v1/ready`. Liveness is the Render health target, and readiness checks DB connectivity and migration state before traffic cutover. Verify a nested URL refresh, browser cookie flags, cross-origin mutation rejection, and proxy-derived rate limits through actual Render ingress. The Blueprint expects one proxy hop. Leftmost client-supplied forwarding values must leave the trusted-hop rate bucket unchanged. Recheck before adding a CDN, custom proxy or second ingress path. Keep `RUN_WORKER=true` on one instance if scheduled school notifications are part of the demo. Redis remains optional.
7. After staging passes, obtain release approval before production deployment. If the app release needs rollback, redeploy the prior application revision and leave the additive SQL migration installed. Document that the session cutover requires users to sign in again. Keep the previous document storage until reconciliation is complete.

### Password reset queue

The API records a PostgreSQL job and returns the same acknowledgement for valid email inputs. Eligible accounts have a school-verified email. Requests are limited by IP and normalized email, including unknown emails. The worker claims jobs with a two-minute lease and makes up to three attempts. Each link expires 30 minutes after the request. Only its SHA-256 digest is stored. A separate secret and random job ID let the worker recreate the same opaque token for retries. The provider sees a stable idempotency key. Network failures, HTTP 429, 409 and 5xx are retried. Permanent provider rejections close the job. If a final send acknowledgement is lost, any link that reached the recipient still works until expiry.

The worker can reclaim unfinished jobs after a restart. If Render sleeps beyond expiry, users can request another link. Rotating the recovery or JWT secret can invalidate outstanding requests, so ask users to request a fresh link after rotation. An accepted reset updates the bcrypt hash, consumes open reset links, and revokes all sessions in one transaction. Keep provider response bodies and reset URLs out of logs.
