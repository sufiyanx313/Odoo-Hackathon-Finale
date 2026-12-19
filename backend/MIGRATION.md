# FirstGear migration checkpoint

Baseline: 73ab1e0 on feat/backend-setup. Migration: feat/microservices-migration.

| Process | Default address | Responsibility |
| --- | --- | --- |
| Gateway | localhost:4000 | Forward public API requests and expose gateway health |
| Identity | 127.0.0.1:4001 | Login, current user, and owner-only office account creation |
| ERP | 127.0.0.1:4002 | Courses, W1 enquiries and follow-ups, and W2 learner search and timeline |

From backend, run npm.cmd run start:identity, npm.cmd run start:erp, and npm.cmd run start:gateway in three PowerShell terminals. The legacy npm start composes the same route modules. All processes must agree on downstream port overrides. Identity and ERP each use one pool against the existing Neon schema and require the same JWT_SECRET. Keep real settings in the ignored backend/.env or inject them into the process environment.

## Validation

- Independently rechecked through a running gateway: 401 on protected Identity and ERP requests without a token, 400 on invalid login input, and 502 when ERP was stopped.
- Prior fixture checks reported four courses, office login, current user, W2 history, owner-only office creation, and W1 transaction/audit behavior.
- Live courses is blocked in this environment: ERP reported ETIMEDOUT and a direct PostgreSQL check also failed. A shared JWT_SECRET was generated in the ignored backend/.env after confirming it was absent. Existing database configuration was preserved.
- Finish live gateway checks after connectivity/configuration is restored: four courses, office login, /auth/me, W1 enquiry creation and W2 learner timeline. Then verify the same flow from M1's frontend. Keep new feature work separate from the migration.

## SQL handoff

Use FirstGear_Team_Final.zip: docs/database/INTERFACE.md for shapes, backend/queries.cjs and backend/team_queries.cjs for bindings, and backend/transaction.cjs for transaction handling. Confirm new bindings with M3. Keep existing migrations and seed data unchanged during the service split.

## Local Redis

The ERP course catalogue caches successful PostgreSQL reads for five minutes.
Cache keys include the database target so separate Neon branches can share Redis.
Missing or unavailable Redis falls back to PostgreSQL. Booking and payment rules
are kept in PostgreSQL.

Set REDIS_URL=redis://127.0.0.1:6379 in the ignored backend/.env. If the team
Compose file is unavailable, start the local Redis 7 container with:

    docker run --name firstgear-redis -d -p 127.0.0.1:6379:6379 redis:7-alpine
    docker exec firstgear-redis redis-cli PING

Use docker start firstgear-redis to restart the existing container. If M1's
Compose stack also uses port 6379, stop this standalone container before
starting Compose.

Verified through the gateway using real local Redis and fixture database rows:
cache miss and hit, 300-second TTL, invalid entry recovery, and database fallback
when Redis is unreachable. Live Neon connectivity timed out separately.
