# FirstGear

The default UI uses the school API. Sign in with an active school account. The six-role selector is available separately for fixture tests.

Use Node 24. Run `npm ci --prefix backend` and `npm ci --prefix frontend`. Configure the ignored `backend/.env` with the assigned development DATABASE_URL and JWT_SECRET. Set DATABASE_TRANSPORT=neon-websocket for the Neon WebSocket transport. Keep connection details and secrets out of the frontend. For the loopback HTTP walkthrough set SESSION_COOKIE_SECURE=false in the backend environment. Keep the default Secure setting for HTTPS deployments.

Run these in separate terminals from the project root.

```sh
npm --prefix backend run start:identity
npm --prefix backend run start:erp
npm --prefix backend run start:gateway
npm --prefix frontend run dev -- --host 127.0.0.1 --port 5174
```

Vite proxies /api to the gateway on port 4000. Identity and ERP use ports 4001 and 4002. Redis is optional for course caching. Use `docker compose up -d redis` with a matching REDIS_URL. For a static hosting setup, configure an equivalent same-origin reverse proxy.

See [the integration notes](frontend/README.md), [API examples](backend/LESSONS.md) and [BION engine contract](docs/bion/ENGINE.md).

## Local review

With Docker Desktop running and dependencies installed, run `node frontend/local-school.mjs`. Open http://127.0.0.1:5175 and use the temporary accounts in the ignored backend/.env.demo-accounts file. This starts a fresh PostgreSQL school with the notification worker disabled. Stop with Ctrl+C.

The gateway and combined server default to 127.0.0.1. Set API_HOST explicitly for other network layouts. Login allows 15 failed attempts and signup allows 8 requests per client IP per 15 minutes, per process. A reverse proxy shares one budget across its clients unless trusted proxy handling is configured. Configure client IP handling, TLS and shared limits before a public multi-instance deployment.
