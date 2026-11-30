-- AnjoLav PostgreSQL migration
-- Session checks and reuse detection look up active tokens by family.
CREATE INDEX IF NOT EXISTS app_auth_refresh_tokens_active_family_idx
  ON app_auth.refresh_tokens (family_id, account_id, expires_at)
  WHERE revoked_at IS NULL;

ALTER TABLE app_auth.mfa_challenges
  ADD COLUMN IF NOT EXISTS origin_session_id uuid REFERENCES app_auth.refresh_tokens(id);

-- Legacy credentials have no provable security epoch. Revoke existing refresh
-- tokens and consume unversioned MFA challenges; affected users must sign in again.
ALTER TABLE app_auth.refresh_tokens ADD COLUMN IF NOT EXISTS session_version integer;
UPDATE app_auth.refresh_tokens token
SET session_version = account.session_version,
    revoked_at = COALESCE(token.revoked_at, now())
FROM app_auth.accounts account
WHERE token.account_id = account.id AND token.session_version IS NULL;
ALTER TABLE app_auth.refresh_tokens ALTER COLUMN session_version SET NOT NULL;

ALTER TABLE app_auth.mfa_challenges ADD COLUMN IF NOT EXISTS session_version integer;
UPDATE app_auth.mfa_challenges SET consumed_at = now()
WHERE session_version IS NULL AND consumed_at IS NULL;
