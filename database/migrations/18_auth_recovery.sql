BEGIN;
SELECT pg_advisory_xact_lock(181821);

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS recovery_verified_email text;

CREATE TABLE IF NOT EXISTS public.auth_sessions (
  id uuid PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_sessions_user ON public.auth_sessions(user_id);
CREATE INDEX IF NOT EXISTS auth_sessions_expiry ON public.auth_sessions(expires_at);

CREATE TABLE IF NOT EXISTS public.auth_reset_requests (
  id uuid PRIMARY KEY,
  user_id integer REFERENCES public.users(id),
  email_key text NOT NULL,
  token_hash bytea UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 minutes',
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  delivered_at timestamptz,
  closed_at timestamptz
);
CREATE INDEX IF NOT EXISTS auth_reset_ready ON public.auth_reset_requests(next_attempt_at)
  WHERE delivered_at IS NULL AND closed_at IS NULL;
CREATE INDEX IF NOT EXISTS auth_reset_user ON public.auth_reset_requests(user_id);
CREATE INDEX IF NOT EXISTS auth_reset_expiry ON public.auth_reset_requests(expires_at);

CREATE TABLE IF NOT EXISTS public.auth_limits (
  key text PRIMARY KEY,
  hits integer NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_limits_expiry ON public.auth_limits(expires_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.auth_sessions, public.auth_reset_requests, public.auth_limits TO firstgear_app;

INSERT INTO public.schema_migrations(version) VALUES ('18_auth_recovery') ON CONFLICT DO NOTHING;
COMMIT;
