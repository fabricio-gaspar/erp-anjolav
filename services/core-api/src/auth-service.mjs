import {
  createJwt,
  createTotpSecret,
  decryptSecret,
  encryptSecret,
  hashPassword,
  opaqueToken,
  tokenHash,
  verifyJwt,
  verifyPassword,
  verifyTotp,
} from "./crypto.mjs";
import { withTransaction } from "./database.mjs";
import { randomUUID } from "node:crypto";

const ACCESS_AUDIENCE = "anjolav-api";
const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;
const CHALLENGE_TTL_SECONDS = 5 * 60;
const RESET_TTL_SECONDS = 30 * 60;
const ACTIVATION_TTL_SECONDS = 72 * 60 * 60;
const GENERIC_LOGIN_ERROR = "Não foi possível entrar com as credenciais informadas.";

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function nowSeconds(clock) {
  return Math.floor(clock().getTime() / 1000);
}

function normalizeLogin(value) {
  const login = typeof value === "string" ? value.trim().toLowerCase() : "";
  const isEmail = login.includes("@");
  const valid = isEmail
    ? /^[^\s@,()%]+@[^\s@,()%]+\.[^\s@,()%]+$/.test(login)
    : /^[a-z0-9._-]{2,64}$/.test(login);
  if (!valid || login.length > 254) throw new ApiError(401, "invalid_credentials", GENERIC_LOGIN_ERROR);
  return login;
}

function validatePassword(value) {
  if (typeof value !== "string" || value.length < 12 || value.length > 128) {
    throw new ApiError(400, "weak_password", "A senha deve ter entre 12 e 128 caracteres.");
  }
  if (!/[a-z]/.test(value) || !/[A-Z]/.test(value) || !/\d/.test(value) || !/[^A-Za-z0-9]/.test(value)) {
    throw new ApiError(400, "weak_password", "Use letras maiúsculas, minúsculas, número e caractere especial na senha.");
  }
  return value;
}

function normalizeCode(value) {
  const code = typeof value === "string" ? value.replace(/\D/g, "") : "";
  if (!/^\d{6}$/.test(code)) throw new ApiError(400, "invalid_mfa_code", "Digite os 6 números do autenticador.");
  return code;
}

function asUuid(value, code = "invalid_request") {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new ApiError(400, code, "Identificador inválido.");
  }
  return value;
}

function accessClaims(account, sessionId, aal, clock) {
  const issuedAt = nowSeconds(clock);
  return {
    aal,
    aud: ACCESS_AUDIENCE,
    exp: issuedAt + ACCESS_TTL_SECONDS,
    iat: issuedAt,
    sid: sessionId,
    sub: account.id,
    sv: account.session_version,
    typ: "access",
  };
}
function jsonValue(value) {
  if (!value || typeof value !== "object") return null;
  return value;
}

export function createAuthService({ pool, config, logger = console, clock = () => new Date() }) {
  async function setClaims(client, account, { aal = "aal1", sessionId = null } = {}) {
    const claims = {
      aal,
      aud: ACCESS_AUDIENCE,
      role: "authenticated",
      sid: sessionId,
      sub: account.id,
      sv: account.session_version,
      typ: "access",
    };
    await client.query("select set_config($1, $2, true)", ["request.jwt.claim.sub", account.id]);
    await client.query("select set_config($1, $2, true)", ["request.jwt.claim.role", "authenticated"]);
    await client.query("select set_config($1, $2, true)", ["request.jwt.claims", JSON.stringify(claims)]);
    return claims;
  }

  async function recordEvent(client, { accountId = null, event, success, request, metadata = {} }) {
    await client.query(
      `insert into app_auth.login_events (account_id, event_type, success, client_ip, user_agent, metadata)
       values ($1, $2, $3, $4::inet, $5, $6::jsonb)`,
      [accountId, event, success, request?.ip || null, request?.userAgent?.slice(0, 1_000) || null, JSON.stringify(metadata)],
    );
  }

  async function findAccount(client, login) {
    const { rows } = await client.query(
      `select id, email, login_name, password_hash, must_activate, account_status, session_version
       from app_auth.accounts
       where lower(email) = $1 or lower(login_name) = $1
       limit 2`,
      [login],
    );
    return rows.length === 1 ? rows[0] : null;
  }

  async function getAccount(client, accountId) {
    const { rows } = await client.query(
      `select id, email, login_name, password_hash, must_activate, account_status, session_version
       from app_auth.accounts where id = $1`,
      [accountId],
    );
    return rows[0] || null;
  }

  async function getProfileAndContext(client, account) {
    const { rows: profileRows } = await client.query(
      `select id, nome, cargo, email, avatar_url, departamento
       from public.funcionarios
       where user_id = $1 and ativo = true
       limit 1`,
      [account.id],
    );
    if (profileRows.length !== 1) throw new ApiError(403, "employee_not_authorized", GENERIC_LOGIN_ERROR);

    try {
      const [{ rows: tenantRows }, { rows: securityRows }] = await Promise.all([
        client.query("select public.get_my_tenant_context() as context"),
        client.query("select public.get_my_security_context() as context"),
      ]);
      const tenantContext = jsonValue(tenantRows[0]?.context);
      const securityContext = jsonValue(securityRows[0]?.context);
      if (!tenantContext || !securityContext || !securityContext.tenantId) {
        throw new Error("context_missing");
      }
      return { profile: profileRows[0], securityContext, tenantContext };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      logger.error?.("auth_context_unavailable", { code: error?.code });
      throw new ApiError(503, "context_unavailable", "Não foi possível validar o acesso à empresa.");
    }
  }

  async function issueSession(client, account, request, { aal = "aal1", familyId = randomUUID() } = {}) {
    const refreshToken = opaqueToken();
    const expiresAt = new Date(clock().getTime() + REFRESH_TTL_SECONDS * 1_000);
    const { rows } = await client.query(
      `insert into app_auth.refresh_tokens
        (family_id, account_id, token_hash, aal, expires_at, client_ip, user_agent)
       values ($1::uuid, $2::uuid, $3, $4, $5, $6::inet, $7)
       returning id`,
      [familyId, account.id, tokenHash(refreshToken, config.refreshTokenPepper), aal, expiresAt, request?.ip || null, request?.userAgent?.slice(0, 1_000) || null],
    );
    const claims = accessClaims(account, rows[0].id, aal, clock);
    return {
      accessToken: createJwt(claims, config.jwtAccessSecret),
      accessTokenExpiresIn: ACCESS_TTL_SECONDS,
      refreshToken,
      refreshTokenExpiresAt: expiresAt.toISOString(),
    };
  }

  async function finishAuthentication(client, account, request) {
    await setClaims(client, account, { aal: "aal1" });
    const context = await getProfileAndContext(client, account);
    const factor = await findActiveMfaFactor(client, account.id);
    const mfaRequired = Boolean(factor) || (context.securityContext.isAdmin === true && context.securityContext.requireMfaForAdmins === true);
    if (mfaRequired) {
      const purpose = factor ? "verify" : "enroll";
      const challengeToken = await createChallenge(client, account, request, purpose);
      return {
        challengeToken,
        mfaEnrollmentRequired: purpose === "enroll",
        mfaRequired: purpose === "verify",
        state: purpose === "enroll" ? "mfa_enrollment_required" : "mfa_required",
      };
    }

    const session = await issueSession(client, account, request);
    return { ...session, context, state: "authenticated" };
  }

  async function createChallenge(client, account, request, purpose) {
    const challengeToken = opaqueToken(32);
    await client.query(
      `insert into app_auth.mfa_challenges (account_id, challenge_hash, purpose, expires_at, client_ip)
       values ($1, $2, $3, $4, $5::inet)`,
      [account.id, tokenHash(challengeToken, config.authTokenPepper), purpose, new Date(clock().getTime() + CHALLENGE_TTL_SECONDS * 1_000), request?.ip || null],
    );
    return challengeToken;
  }

  async function findActiveMfaFactor(client, accountId) {
    const { rows } = await client.query(
      `select id, secret_ciphertext, secret_iv, secret_tag, last_used_counter
       from app_auth.mfa_totp_factors
       where account_id = $1 and status = 'verified' and revoked_at is null
       order by verified_at desc
       limit 1`,
      [accountId],
    );
    return rows[0] || null;
  }

  async function login({ login, password, request }) {
    const normalizedLogin = normalizeLogin(login);
    if (typeof password !== "string" || password.length === 0 || password.length > 128) {
      throw new ApiError(401, "invalid_credentials", GENERIC_LOGIN_ERROR);
    }

    return withTransaction(pool, config, async (client) => {
      const account = await findAccount(client, normalizedLogin);
      const passwordMatches = account?.password_hash ? await verifyPassword(password, account.password_hash) : false;
      if (!account || !passwordMatches || account.account_status !== "active") {
        if (!account) await hashPassword(password);
        await recordEvent(client, { accountId: account?.id || null, event: "login_failure", success: false, request });
        throw new ApiError(401, "invalid_credentials", GENERIC_LOGIN_ERROR);
      }
      if (account.must_activate) {
        await recordEvent(client, { accountId: account.id, event: "login_failure", success: false, request, metadata: { reason: "activation_required" } });
        throw new ApiError(403, "activation_required", "Esta conta precisa ser ativada antes do primeiro acesso.");
      }

      const result = await finishAuthentication(client, account, request);
      if (result.state === "authenticated") {
        await recordEvent(client, { accountId: account.id, event: "login_success", success: true, request });
      }
      return result;
    });
  }

  async function authenticate(accessToken, callback) {
    let claims;
    try {
      claims = verifyJwt(accessToken, config.jwtAccessSecret, { audience: ACCESS_AUDIENCE, type: "access", now: nowSeconds(clock) });
    } catch {
      throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
    }
    asUuid(claims.sub, "invalid_session");
    if (!Number.isInteger(claims.sv) || !claims.sid) throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");

    return withTransaction(pool, config, async (client) => {
      const account = await getAccount(client, claims.sub);
      if (!account || account.account_status !== "active" || account.must_activate || account.session_version !== claims.sv) {
        throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
      }
      await setClaims(client, account, { aal: claims.aal === "aal2" ? "aal2" : "aal1", sessionId: claims.sid });
      return callback({ account, claims, client });
    }, claims);
  }

  async function refresh({ refreshToken, request }) {
    if (typeof refreshToken !== "string" || refreshToken.length < 32) {
      throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
    }
    return withTransaction(pool, config, async (client) => {
      const { rows } = await client.query(
        `select token.*, account.email, account.login_name, account.password_hash, account.must_activate,
                account.account_status, account.session_version
         from app_auth.refresh_tokens token
         join app_auth.accounts account on account.id = token.account_id
         where token.token_hash = $1
         for update`,
        [tokenHash(refreshToken, config.refreshTokenPepper)],
      );
      const token = rows[0];
      if (!token || token.revoked_at || new Date(token.expires_at) <= clock() || token.account_status !== "active" || token.must_activate) {
        if (token?.family_id) {
          await client.query("update app_auth.refresh_tokens set revoked_at = now() where family_id = $1 and revoked_at is null", [token.family_id]);
        }
        throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
      }
      await client.query("update app_auth.refresh_tokens set revoked_at = now(), last_seen_at = now() where id = $1", [token.id]);
      const account = {
        account_status: token.account_status,
        email: token.email,
        id: token.account_id,
        login_name: token.login_name,
        must_activate: token.must_activate,
        password_hash: token.password_hash,
        session_version: token.session_version,
      };
      const next = await issueSession(client, account, request, { aal: token.aal === "aal2" ? "aal2" : "aal1", familyId: token.family_id });
      await recordEvent(client, { accountId: account.id, event: "refresh", success: true, request });
      return next;
    });
  }

  async function logout({ accessToken, refreshToken, request, all = false }) {
    return authenticate(accessToken, async ({ account, client }) => {
      if (all) {
        await client.query("update app_auth.accounts set session_version = session_version + 1 where id = $1", [account.id]);
        await client.query("update app_auth.refresh_tokens set revoked_at = now() where account_id = $1 and revoked_at is null", [account.id]);
        await recordEvent(client, { accountId: account.id, event: "logout_all", success: true, request });
      } else if (refreshToken) {
        await client.query(
          "update app_auth.refresh_tokens set revoked_at = now() where account_id = $1 and token_hash = $2 and revoked_at is null",
          [account.id, tokenHash(refreshToken, config.refreshTokenPepper)],
        );
        await recordEvent(client, { accountId: account.id, event: "logout", success: true, request });
      }
      return { ok: true };
    });
  }

  async function context(accessToken) {
    return authenticate(accessToken, async ({ account, client }) => getProfileAndContext(client, account));
  }

  async function startMfaEnrollment({ accessToken = null, challengeToken = null, request }) {
    const start = async ({ account, client }) => {
      await client.query(
        "update app_auth.mfa_totp_factors set revoked_at = now() where account_id = $1 and status = 'pending' and revoked_at is null",
        [account.id],
      );
      const secret = createTotpSecret();
      const encrypted = encryptSecret(secret, config.mfaEncryptionKey);
      const { rows } = await client.query(
        `insert into app_auth.mfa_totp_factors
          (account_id, secret_ciphertext, secret_iv, secret_tag)
         values ($1, $2, $3, $4)
         returning id`,
        [account.id, encrypted.ciphertext, encrypted.iv, encrypted.tag],
      );
      return {
        factorId: rows[0].id,
        secret,
        uri: `otpauth://totp/${encodeURIComponent(`AnjoLav:${account.email}`)}?secret=${secret}&issuer=${encodeURIComponent("AnjoLav")}&algorithm=SHA1&digits=6&period=30`,
      };
    };
    if (accessToken) {
      return authenticate(accessToken, async ({ account, client }) => {
        const enrollment = await start({ account, client });
        return {
          ...enrollment,
          challengeToken: await createChallenge(client, account, request, "enroll"),
        };
      });
    }
    return withChallenge(challengeToken, "enroll", request, start, false);
  }

  async function verifyMfa({ challengeToken, factorId, code, request }) {
    return withChallenge(challengeToken, null, request, async ({ account, client, challenge }) => {
      const id = asUuid(factorId, "invalid_mfa_factor");
      const { rows } = await client.query(
        `select id, secret_ciphertext, secret_iv, secret_tag, last_used_counter, status
         from app_auth.mfa_totp_factors
         where id = $1 and account_id = $2 and revoked_at is null
         for update`,
        [id, account.id],
      );
      const factor = rows[0];
      if (!factor || (challenge.purpose === "verify" && factor.status !== "verified") || (challenge.purpose === "enroll" && factor.status !== "pending")) {
        throw new ApiError(400, "invalid_mfa_factor", "Fator de autenticação inválido.");
      }
      const counter = verifyTotp(
        decryptSecret({ ciphertext: factor.secret_ciphertext, iv: factor.secret_iv, tag: factor.secret_tag }, config.mfaEncryptionKey),
        normalizeCode(code),
      );
      if (counter === null || (factor.last_used_counter !== null && counter <= Number(factor.last_used_counter))) {
        await recordEvent(client, { accountId: account.id, event: "mfa_failure", success: false, request });
        throw new ApiError(401, "invalid_mfa_code", "Código de autenticação inválido.");
      }
      await client.query(
        `update app_auth.mfa_totp_factors
         set status = 'verified', verified_at = coalesce(verified_at, now()), last_used_counter = $2
         where id = $1`,
        [factor.id, counter],
      );
      await client.query("update app_auth.mfa_challenges set consumed_at = now() where id = $1", [challenge.id]);
      const session = await issueSession(client, account, request, { aal: "aal2" });
      const context = await getProfileAndContext(client, account);
      await recordEvent(client, { accountId: account.id, event: challenge.purpose === "enroll" ? "mfa_enroll" : "mfa_verify", success: true, request });
      return { ...session, context, state: "authenticated" };
    });
  }

  async function withChallenge(challengeToken, expectedPurpose, request, callback, consume = false) {
    if (typeof challengeToken !== "string" || challengeToken.length < 32) throw new ApiError(401, "invalid_challenge", "Desafio de autenticação inválido.");
    return withTransaction(pool, config, async (client) => {
      const { rows } = await client.query(
        `select challenge.*, account.email, account.login_name, account.password_hash, account.must_activate,
                account.account_status, account.session_version
         from app_auth.mfa_challenges challenge
         join app_auth.accounts account on account.id = challenge.account_id
         where challenge.challenge_hash = $1
         for update`,
        [tokenHash(challengeToken, config.authTokenPepper)],
      );
      const row = rows[0];
      if (!row || row.consumed_at || new Date(row.expires_at) <= clock() || row.account_status !== "active" || row.must_activate || (expectedPurpose && row.purpose !== expectedPurpose)) {
        throw new ApiError(401, "invalid_challenge", "Desafio de autenticação inválido.");
      }
      const account = {
        account_status: row.account_status,
        email: row.email,
        id: row.account_id,
        login_name: row.login_name,
        must_activate: row.must_activate,
        password_hash: row.password_hash,
        session_version: row.session_version,
      };
      await setClaims(client, account, { aal: "aal1" });
      const result = await callback({ account, challenge: row, client });
      if (consume) await client.query("update app_auth.mfa_challenges set consumed_at = now() where id = $1", [row.id]);
      return result;
    });
  }

  async function activate({ token, password, request }) {
    return completeOneTimePasswordFlow({ token, password, request, table: "activation_tokens", event: "activation", requiredActivation: true });
  }

  async function resetPassword({ token, password, request }) {
    return completeOneTimePasswordFlow({ token, password, request, table: "password_reset_tokens", event: "password_reset", requiredActivation: false });
  }

  async function completeOneTimePasswordFlow({ token, password, request, table, event, requiredActivation }) {
    if (typeof token !== "string" || token.length < 32) throw new ApiError(400, "invalid_token", "Link de segurança inválido ou expirado.");
    const safePassword = validatePassword(password);
    const passwordHash = await hashPassword(safePassword);
    return withTransaction(pool, config, async (client) => {
      const { rows } = await client.query(
        `select token.id as token_id, token.consumed_at, token.expires_at,
                account.id, account.email, account.login_name, account.password_hash,
                account.must_activate, account.account_status, account.session_version
         from app_auth.${table} token
         join app_auth.accounts account on account.id = token.account_id
         where token.token_hash = $1
         for update`,
        [tokenHash(token, config.authTokenPepper)],
      );
      const account = rows[0];
      if (!account || account.consumed_at || new Date(account.expires_at) <= clock() || account.account_status !== "active") {
        throw new ApiError(400, "invalid_token", "Link de segurança inválido ou expirado.");
      }
      await client.query(`update app_auth.${table} set consumed_at = now() where id = $1`, [account.token_id]);
      await client.query(
        `update app_auth.accounts
         set password_hash = $2, password_changed_at = now(), must_activate = $3, session_version = session_version + 1
         where id = $1`,
        [account.id, passwordHash, requiredActivation ? false : account.must_activate],
      );
      await client.query("update app_auth.refresh_tokens set revoked_at = now() where account_id = $1 and revoked_at is null", [account.id]);
      const nextAccount = { ...account, must_activate: requiredActivation ? false : account.must_activate, session_version: account.session_version + 1 };
      const result = await finishAuthentication(client, nextAccount, request);
      await recordEvent(client, { accountId: account.id, event, success: true, request });
      return result;
    });
  }

  async function requestPasswordReset({ login, request }) {
    let normalizedLogin;
    try {
      normalizedLogin = normalizeLogin(login);
    } catch {
      return { accepted: true };
    }
    return withTransaction(pool, config, async (client) => {
      const account = await findAccount(client, normalizedLogin);
      if (!account || account.account_status !== "active" || account.must_activate) return { accepted: true };
      const rawToken = opaqueToken(32);
      await client.query(
        `insert into app_auth.password_reset_tokens (account_id, token_hash, expires_at, requested_ip)
         values ($1, $2, $3, $4::inet)`,
        [account.id, tokenHash(rawToken, config.authTokenPepper), new Date(clock().getTime() + RESET_TTL_SECONDS * 1_000), request?.ip || null],
      );
      if (config.authTokenDelivery === "console") {
        logger.info?.("password_reset_link", { email: account.email, url: `${config.appOrigin}/redefinir-senha?token=${rawToken}` });
      }
      return { accepted: true };
    });
  }

  async function changePassword({ accessToken, currentPassword, password, request }) {
    const safePassword = validatePassword(password);
    return authenticate(accessToken, async ({ account, claims, client }) => {
      if (!account.password_hash || !(await verifyPassword(currentPassword || "", account.password_hash))) {
        throw new ApiError(401, "invalid_credentials", GENERIC_LOGIN_ERROR);
      }
      const passwordHash = await hashPassword(safePassword);
      const { rows } = await client.query(
        `update app_auth.accounts
         set password_hash = $2, password_changed_at = now(), session_version = session_version + 1
         where id = $1 returning session_version`,
        [account.id, passwordHash],
      );
      await client.query("update app_auth.refresh_tokens set revoked_at = now() where account_id = $1 and revoked_at is null", [account.id]);
      const nextAccount = { ...account, session_version: rows[0].session_version };
      const session = await issueSession(client, nextAccount, request, { aal: claims.aal === "aal2" ? "aal2" : "aal1" });
      await recordEvent(client, { accountId: account.id, event: "password_reset", success: true, request, metadata: { source: "authenticated_change" } });
      return session;
    });
  }

  async function issueActivationToken({ login, issuedBy = "manual" }) {
    const normalizedLogin = normalizeLogin(login);
    return withTransaction(pool, config, async (client) => {
      const account = await findAccount(client, normalizedLogin);
      if (!account || account.account_status !== "active") throw new ApiError(404, "account_not_found", "Conta não localizada.");
      const rawToken = opaqueToken(32);
      await client.query("update app_auth.activation_tokens set consumed_at = now() where account_id = $1 and consumed_at is null", [account.id]);
      await client.query(
        `insert into app_auth.activation_tokens (account_id, token_hash, expires_at, issued_by)
         values ($1, $2, $3, $4)`,
        [account.id, tokenHash(rawToken, config.authTokenPepper), new Date(clock().getTime() + ACTIVATION_TTL_SECONDS * 1_000), issuedBy.slice(0, 160)],
      );
      return { email: account.email, expiresInSeconds: ACTIVATION_TTL_SECONDS, token: rawToken };
    });
  }

  return {
    activate,
    authenticate,
    changePassword,
    context,
    issueActivationToken,
    login,
    logout,
    refresh,
    requestPasswordReset,
    resetPassword,
    startMfaEnrollment,
    verifyMfa,
  };
}
