-- AnjoLav PostgreSQL migration
-- Base de autenticação própria para a API AnjoLav, sem credenciais no navegador.

CREATE SCHEMA IF NOT EXISTS app_auth;
CREATE SCHEMA IF NOT EXISTS auth;

REVOKE ALL ON SCHEMA app_auth FROM PUBLIC;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anjolav_api') THEN
    CREATE ROLE anjolav_api NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
END
$$;

GRANT authenticated TO anjolav_api;
GRANT USAGE ON SCHEMA auth TO anjolav_api;
GRANT USAGE ON SCHEMA app_auth TO anjolav_api;

-- Compatibilidade com as policies e funções de domínio já existentes. A API
-- define estas configurações exclusivamente dentro da transação da requisição.
-- Quando o dump já trouxer as funções nativas do Supabase, elas são mantidas:
-- a semântica de request.jwt.claim.* é a mesma e não assumimos sua propriedade.
DO $$
BEGIN
  IF to_regprocedure('auth.uid()') IS NULL THEN
    EXECUTE $create$
      CREATE FUNCTION auth.uid()
      RETURNS uuid
      LANGUAGE sql
      STABLE
      SET search_path = pg_catalog
      AS $body$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $body$
    $create$;
  END IF;

  IF to_regprocedure('auth.role()') IS NULL THEN
    EXECUTE $create$
      CREATE FUNCTION auth.role()
      RETURNS text
      LANGUAGE sql
      STABLE
      SET search_path = pg_catalog
      AS $body$
        SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), 'anon');
      $body$
    $create$;
  END IF;

  IF to_regprocedure('auth.jwt()') IS NULL THEN
    EXECUTE $create$
      CREATE FUNCTION auth.jwt()
      RETURNS jsonb
      LANGUAGE sql
      STABLE
      SET search_path = pg_catalog
      AS $body$
        SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
      $body$
    $create$;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS app_auth.accounts (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  login_name text NULL,
  password_hash text NULL,
  password_changed_at timestamptz NULL,
  must_activate boolean NOT NULL DEFAULT true,
  account_status text NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active', 'disabled', 'locked')),
  session_version integer NOT NULL DEFAULT 0 CHECK (session_version >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS app_auth_accounts_email_unique
  ON app_auth.accounts (lower(email));

CREATE UNIQUE INDEX IF NOT EXISTS app_auth_accounts_login_unique
  ON app_auth.accounts (lower(login_name))
  WHERE login_name IS NOT NULL;

CREATE TABLE IF NOT EXISTS app_auth.refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES app_auth.accounts(id) ON DELETE CASCADE,
  token_hash char(64) NOT NULL UNIQUE,
  aal text NOT NULL DEFAULT 'aal1' CHECK (aal IN ('aal1', 'aal2')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz NULL,
  revoked_at timestamptz NULL,
  replaced_by uuid NULL REFERENCES app_auth.refresh_tokens(id),
  client_ip inet NULL,
  user_agent text NULL,
  CHECK (expires_at > issued_at)
);

CREATE INDEX IF NOT EXISTS app_auth_refresh_tokens_account_active_idx
  ON app_auth.refresh_tokens (account_id, expires_at DESC)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS app_auth.activation_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES app_auth.accounts(id) ON DELETE CASCADE,
  token_hash char(64) NOT NULL UNIQUE,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz NULL,
  issued_by text NOT NULL DEFAULT 'system',
  CHECK (expires_at > issued_at)
);

CREATE INDEX IF NOT EXISTS app_auth_activation_tokens_account_active_idx
  ON app_auth.activation_tokens (account_id, expires_at DESC)
  WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS app_auth.password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES app_auth.accounts(id) ON DELETE CASCADE,
  token_hash char(64) NOT NULL UNIQUE,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz NULL,
  requested_ip inet NULL,
  CHECK (expires_at > issued_at)
);

CREATE INDEX IF NOT EXISTS app_auth_password_reset_tokens_account_active_idx
  ON app_auth.password_reset_tokens (account_id, expires_at DESC)
  WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS app_auth.mfa_totp_factors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES app_auth.accounts(id) ON DELETE CASCADE,
  friendly_name text NOT NULL DEFAULT 'AnjoLav ERP',
  secret_ciphertext bytea NOT NULL,
  secret_iv bytea NOT NULL,
  secret_tag bytea NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified')),
  created_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz NULL,
  last_used_counter bigint NULL,
  revoked_at timestamptz NULL
);

CREATE INDEX IF NOT EXISTS app_auth_mfa_totp_factors_account_active_idx
  ON app_auth.mfa_totp_factors (account_id, verified_at DESC)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS app_auth.mfa_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES app_auth.accounts(id) ON DELETE CASCADE,
  challenge_hash char(64) NOT NULL UNIQUE,
  purpose text NOT NULL DEFAULT 'verify' CHECK (purpose IN ('verify', 'enroll')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz NULL,
  client_ip inet NULL,
  CHECK (expires_at > issued_at)
);

CREATE INDEX IF NOT EXISTS app_auth_mfa_challenges_account_active_idx
  ON app_auth.mfa_challenges (account_id, expires_at DESC)
  WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS app_auth.login_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id uuid NULL REFERENCES app_auth.accounts(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (event_type IN (
    'login_success', 'login_failure', 'logout', 'logout_all', 'refresh',
    'activation', 'password_reset', 'mfa_enroll', 'mfa_verify', 'mfa_failure'
  )),
  success boolean NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  client_ip inet NULL,
  user_agent text NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS app_auth_login_events_account_occurred_idx
  ON app_auth.login_events (account_id, occurred_at DESC);

CREATE OR REPLACE FUNCTION app_auth.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS app_auth_accounts_touch_updated_at ON app_auth.accounts;
CREATE TRIGGER app_auth_accounts_touch_updated_at
  BEFORE UPDATE ON app_auth.accounts
  FOR EACH ROW EXECUTE FUNCTION app_auth.touch_updated_at();

-- A cópia do banco já contém os identificadores de usuários, mas não os hashes
-- de senha. Cada conta importada exige ativação segura antes do primeiro acesso.
DO $$
BEGIN
  IF to_regclass('public.funcionarios') IS NOT NULL THEN
    INSERT INTO app_auth.accounts (id, email, login_name, must_activate, account_status)
    SELECT DISTINCT ON (lower(trim(f.email)))
      f.user_id,
      lower(trim(f.email)),
      NULLIF(lower(trim(f.login)), ''),
      true,
      CASE WHEN COALESCE(f.ativo, true) THEN 'active' ELSE 'disabled' END
    FROM public.funcionarios AS f
    WHERE f.user_id IS NOT NULL
      AND NULLIF(trim(f.email), '') IS NOT NULL
    ORDER BY lower(trim(f.email)), f.id
    ON CONFLICT DO NOTHING;
  END IF;
END
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA app_auth TO anjolav_api;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA app_auth TO anjolav_api;

DO $$
BEGIN
  IF to_regclass('public.funcionarios') IS NOT NULL THEN
    GRANT USAGE ON SCHEMA public TO anjolav_api;
    GRANT SELECT ON TABLE public.funcionarios TO anjolav_api;
  END IF;
END
$$;
