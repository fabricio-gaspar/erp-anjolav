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
import { rejectAfterCommit, withTransaction } from "./database.mjs";
import { randomUUID } from "node:crypto";
import { isSupportedLegacyBcrypt } from "./legacy-bcrypt-policy.mjs";
import { checkAdminActivationSecurity } from "./admin-activation-security.mjs";

const ACCESS_AUDIENCE = "anjolav-api";
const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;
const CHALLENGE_TTL_SECONDS = 5 * 60;
const RESET_TTL_SECONDS = 30 * 60;
const ACTIVATION_TTL_SECONDS = 72 * 60 * 60;
const ADMIN_ACTIVATION_TTL_SECONDS = 30 * 60;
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
    await client.query("select set_config($1, $2, true)", ["request.jwt.claim", JSON.stringify(claims)]);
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

  // Lock order for security mutations: account, then token/challenge, then factor.
  async function getAccount(client, accountId, { lock = false } = {}) {
    const { rows } = await client.query(
      `select id, email, login_name, password_hash, must_activate, account_status, session_version
       from app_auth.accounts where id = $1 ${lock === "share" ? "for share" : lock ? "for update" : ""}`,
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

  async function issueSession(client, account, request, { aal = "aal1", familyId = randomUUID(), setContextClaims = false } = {}) {
    const refreshToken = opaqueToken();
    const expiresAt = new Date(clock().getTime() + REFRESH_TTL_SECONDS * 1_000);
    const { rows } = await client.query(
      `insert into app_auth.refresh_tokens
        (family_id, account_id, token_hash, aal, expires_at, client_ip, user_agent, session_version)
       values ($1::uuid, $2::uuid, $3, $4, $5, $6::inet, $7, $8)
       returning id`,
      [familyId, account.id, tokenHash(refreshToken, config.refreshTokenPepper), aal, expiresAt, request?.ip || null, request?.userAgent?.slice(0, 1_000) || null, account.session_version],
    );
    const claims = accessClaims(account, rows[0].id, aal, clock);
    if (setContextClaims) await setClaims(client, account, { aal, sessionId: rows[0].id });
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
        ...(factor ? { factorId: factor.id } : {}),
        mfaEnrollmentRequired: purpose === "enroll",
        mfaRequired: purpose === "verify",
        state: purpose === "enroll" ? "mfa_enrollment_required" : "mfa_required",
      };
    }

    const session = await issueSession(client, account, request);
    return { ...session, context, state: "authenticated" };
  }

  async function createChallenge(client, account, request, purpose, originSessionId = null) {
    const challengeToken = opaqueToken(32);
    await client.query(
      `insert into app_auth.mfa_challenges (account_id, challenge_hash, purpose, expires_at, client_ip, origin_session_id, session_version)
       values ($1, $2, $3, $4, $5::inet, $6, $7)`,
      [account.id, tokenHash(challengeToken, config.authTokenPepper), purpose, new Date(clock().getTime() + CHALLENGE_TTL_SECONDS * 1_000), request?.ip || null, originSessionId, account.session_version],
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
      let account = await findAccount(client, normalizedLogin);
      const passwordMatches = account?.password_hash ? await verifyPassword(password, account.password_hash) : false;
      if (!account || !passwordMatches || account.account_status !== "active") {
        if (!account) await hashPassword(password);
        await recordEvent(client, { accountId: account?.id || null, event: "login_failure", success: false, request });
        return rejectAfterCommit(new ApiError(401, "invalid_credentials", GENERIC_LOGIN_ERROR));
      }
      // Compute before the lock; commit only if the credential and epoch
      // still match the values used during verification.
      const upgradedHash = !account.must_activate && isSupportedLegacyBcrypt(account.password_hash)
        ? await hashPassword(password) : null;
      // Password verification is deliberately outside the account lock. Recheck
      // the exact credentials and security epoch before issuing anything.
      const verifiedAccount = account;
      account = await getAccount(client, account.id, { lock: true });
      if (!account || account.password_hash !== verifiedAccount.password_hash ||
          account.session_version !== verifiedAccount.session_version || account.account_status !== "active") {
        await recordEvent(client, { accountId: verifiedAccount.id, event: "login_failure", success: false, request });
        return rejectAfterCommit(new ApiError(401, "invalid_credentials", GENERIC_LOGIN_ERROR));
      }
      if (account.must_activate) {
        await recordEvent(client, { accountId: account.id, event: "login_failure", success: false, request, metadata: { reason: "activation_required" } });
        return rejectAfterCommit(new ApiError(403, "activation_required", "Esta conta precisa ser ativada antes do primeiro acesso."));
      }

      if (upgradedHash) {
        await client.query("update app_auth.accounts set password_hash=$2 where id=$1", [account.id, upgradedHash]);
      }

      const result = await finishAuthentication(client, account, request);
      if (result.state === "authenticated") {
        await recordEvent(client, { accountId: account.id, event: "login_success", success: true, request });
      }
      return result;
    });
  }

  async function sessionIsActive(client, accountId, sessionId) {
    const { rows } = await client.query(
      `select exists (
         select 1 from app_auth.refresh_tokens issued
         join app_auth.refresh_tokens active on active.family_id = issued.family_id
           and active.account_id = issued.account_id
         where issued.id = $1 and issued.account_id = $2
           and active.revoked_at is null and active.expires_at > now()
       ) as valid`,
      [sessionId, accountId],
    );
    return rows[0]?.valid === true;
  }

  async function authenticate(accessToken, callback, { readOnly = false } = {}) {
    let claims;
    try {
      claims = verifyJwt(accessToken, config.jwtAccessSecret, { audience: ACCESS_AUDIENCE, type: "access", now: nowSeconds(clock) });
    } catch {
      throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
    }
    asUuid(claims.sub, "invalid_session");
    asUuid(claims.sid, "invalid_session");
    if (!Number.isInteger(claims.sv)) throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");

    return withTransaction(pool, config, async (client) => {
      const account = await getAccount(client, claims.sub, { lock: readOnly ? "share" : true });
      if (!account || account.account_status !== "active" || account.must_activate || account.session_version !== claims.sv) {
        throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
      }
      // A rotated token remains valid only while its refresh-token family has an
      // active member. Reuse detection or logout revokes the entire family.
      if (!await sessionIsActive(client, account.id, claims.sid)) throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
      await setClaims(client, account, { aal: claims.aal === "aal2" ? "aal2" : "aal1", sessionId: claims.sid });
      return callback({ account, claims, client });
    }, claims);
  }

  async function refresh({ refreshToken, request }) {
    if (typeof refreshToken !== "string" || refreshToken.length < 32) {
      throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
    }
    return withTransaction(pool, config, async (client) => {
      const hash = tokenHash(refreshToken, config.refreshTokenPepper);
      const lookup = await client.query("select account_id from app_auth.refresh_tokens where token_hash = $1", [hash]);
      const account = lookup.rows[0] ? await getAccount(client, lookup.rows[0].account_id, { lock: true }) : null;
      const { rows } = account
        ? await client.query("select * from app_auth.refresh_tokens where token_hash = $1 and account_id = $2 for update", [hash, account.id])
        : { rows: [] };
      const token = rows[0];
      if (!token || token.revoked_at || new Date(token.expires_at) <= clock() || account.account_status !== "active" || account.must_activate || token.session_version !== account.session_version) {
        if (token?.family_id) {
          await client.query("update app_auth.refresh_tokens set revoked_at = now() where family_id = $1 and account_id = $2 and revoked_at is null", [token.family_id, account.id]);
        }
        return rejectAfterCommit(new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente."));
      }
      await client.query("update app_auth.refresh_tokens set revoked_at = now(), last_seen_at = now() where id = $1", [token.id]);
      const next = await issueSession(client, account, request, { aal: token.aal === "aal2" ? "aal2" : "aal1", familyId: token.family_id });
      await recordEvent(client, { accountId: account.id, event: "refresh", success: true, request });
      return next;
    });
  }

  async function logout({ accessToken, refreshToken, request, all = false }) {
    const revoke = async ({ account, claims, client }) => {
      if (all) {
        await client.query("update app_auth.accounts set session_version = session_version + 1 where id = $1", [account.id]);
        await client.query("update app_auth.mfa_challenges set consumed_at = now() where account_id = $1 and consumed_at is null", [account.id]);
        await client.query("update app_auth.refresh_tokens set revoked_at = now() where account_id = $1 and revoked_at is null", [account.id]);
        await recordEvent(client, { accountId: account.id, event: "logout_all", success: true, request });
      } else {
        await client.query(
          `update app_auth.refresh_tokens set revoked_at = now()
           where account_id = $1 and revoked_at is null and family_id = (
             select family_id from app_auth.refresh_tokens where id = $2 and account_id = $1
           )`,
          [account.id, claims.sid],
        );
        await recordEvent(client, { accountId: account.id, event: "logout", success: true, request });
      }
      return { ok: true };
    };
    try {
      return await authenticate(accessToken, revoke);
    } catch (error) {
      if (all || error?.code !== "invalid_session" || typeof refreshToken !== "string" || refreshToken.length < 32) throw error;
    }
    let claims;
    try {
      claims = verifyJwt(accessToken, config.jwtAccessSecret, { audience: ACCESS_AUDIENCE, type: "access", now: 0 });
      asUuid(claims.sub, "invalid_session");
      asUuid(claims.sid, "invalid_session");
      if (!Number.isInteger(claims.sv)) throw new Error("invalid");
    } catch {
      throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
    }
    return withTransaction(pool, config, async (client) => {
      const account = await getAccount(client, claims.sub, { lock: true });
      if (!account || account.account_status !== "active" || account.must_activate || account.session_version !== claims.sv) {
        throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
      }
      const { rows } = await client.query(
        `select token.id from app_auth.refresh_tokens token
         join app_auth.refresh_tokens issued on issued.family_id = token.family_id and issued.account_id = token.account_id
         where token.account_id = $1 and issued.id = $2 and token.token_hash = $3
           and token.revoked_at is null and token.expires_at > now() and token.session_version = $4`,
        [account.id, claims.sid, tokenHash(refreshToken, config.refreshTokenPepper), account.session_version],
      );
      if (!rows[0]) throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
      return revoke({ account, claims, client });
    });
  }

  async function context(accessToken) {
    return authenticate(accessToken, async ({ account, client }) => getProfileAndContext(client, account), { readOnly: true });
  }

  async function startMfaEnrollment({ accessToken = null, challengeToken = null, request }) {
    const start = async ({ account, claims, client }) => {
      if (await findActiveMfaFactor(client, account.id) && claims?.aal !== "aal2") {
        throw new ApiError(403, "mfa_required", "Confirme a autenticação em duas etapas antes de cadastrar outro autenticador.");
      }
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
      return authenticate(accessToken, async ({ account, claims, client }) => {
        const enrollment = await start({ account, claims, client });
        return {
          ...enrollment,
          challengeToken: await createChallenge(client, account, request, "enroll", claims.sid),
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
      // An enrollment challenge may predate the first verified factor. A later
      // factor still requires an active AAL2 origin, including for old challenges.
      if (challenge.purpose === "enroll" && await findActiveMfaFactor(client, account.id)) {
        const origin = challenge.origin_session_id
          ? await client.query("select aal from app_auth.refresh_tokens where id = $1 and account_id = $2", [challenge.origin_session_id, account.id])
          : { rows: [] };
        if (origin.rows[0]?.aal !== "aal2") {
          throw new ApiError(403, "mfa_required", "Confirme a autenticação em duas etapas antes de cadastrar outro autenticador.");
        }
      }
      const counter = verifyTotp(
        decryptSecret({ ciphertext: factor.secret_ciphertext, iv: factor.secret_iv, tag: factor.secret_tag }, config.mfaEncryptionKey),
        normalizeCode(code),
        { now: clock().getTime() },
      );
      if (counter === null || (factor.last_used_counter !== null && counter <= Number(factor.last_used_counter))) {
        await recordEvent(client, { accountId: account.id, event: "mfa_failure", success: false, request });
        return rejectAfterCommit(new ApiError(401, "invalid_mfa_code", "Código de autenticação inválido."));
      }
      await client.query(
        `update app_auth.mfa_totp_factors
         set status = 'verified', verified_at = coalesce(verified_at, now()), last_used_counter = $2
         where id = $1`,
        [factor.id, counter],
      );
      let sessionAccount = account;
      let familyId;
      if (challenge.purpose === "enroll") {
        // A newly verified factor changes the account's security posture. No
        // previous session or challenge may survive, even the origin session.
        const { rows: versions } = await client.query(
          "update app_auth.accounts set session_version = session_version + 1 where id = $1 returning session_version", [account.id],
        );
        sessionAccount = { ...account, session_version: versions[0].session_version };
        await client.query("update app_auth.mfa_challenges set consumed_at = now() where account_id = $1 and consumed_at is null", [account.id]);
        await client.query("update app_auth.refresh_tokens set revoked_at = now() where account_id = $1 and revoked_at is null", [account.id]);
      } else {
        await client.query("update app_auth.mfa_challenges set consumed_at = now() where id = $1", [challenge.id]);
        if (challenge.origin_session_id) {
          const origin = await client.query("select family_id from app_auth.refresh_tokens where id = $1 and account_id = $2", [challenge.origin_session_id, account.id]);
          familyId = origin.rows[0].family_id;
        }
      }
      const session = await issueSession(client, sessionAccount, request, { aal: "aal2", setContextClaims: true, ...(familyId ? { familyId } : {}) });
      const context = await getProfileAndContext(client, sessionAccount);
      await recordEvent(client, { accountId: account.id, event: challenge.purpose === "enroll" ? "mfa_enroll" : "mfa_verify", success: true, request });
      return { ...session, context, state: "authenticated" };
    });
  }

  async function withChallenge(challengeToken, expectedPurpose, request, callback, consume = false) {
    if (typeof challengeToken !== "string" || challengeToken.length < 32) throw new ApiError(401, "invalid_challenge", "Desafio de autenticação inválido.");
    return withTransaction(pool, config, async (client) => {
      const hash = tokenHash(challengeToken, config.authTokenPepper);
      const lookup = await client.query("select account_id from app_auth.mfa_challenges where challenge_hash = $1", [hash]);
      const account = lookup.rows[0] ? await getAccount(client, lookup.rows[0].account_id, { lock: true }) : null;
      const { rows } = account
        ? await client.query("select * from app_auth.mfa_challenges where challenge_hash = $1 and account_id = $2 for update", [hash, account.id])
        : { rows: [] };
      const row = rows[0];
      if (!row || row.consumed_at || new Date(row.expires_at) <= clock() || account.account_status !== "active" || account.must_activate || row.session_version === null || row.session_version !== account.session_version || (expectedPurpose && row.purpose !== expectedPurpose)) {
        throw new ApiError(401, "invalid_challenge", "Desafio de autenticação inválido.");
      }
      if (row.origin_session_id && !await sessionIsActive(client, row.account_id, row.origin_session_id)) {
        throw new ApiError(401, "invalid_challenge", "Desafio de autenticação inválido.");
      }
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
      const hash = tokenHash(token, config.authTokenPepper);
      const lookup = await client.query(`select account_id from app_auth.${table} where token_hash = $1`, [hash]);
      const account = lookup.rows[0] ? await getAccount(client, lookup.rows[0].account_id, { lock: true }) : null;
      const { rows } = account
        ? await client.query(`select id as token_id, consumed_at, expires_at from app_auth.${table} where token_hash = $1 and account_id = $2 for update`, [hash, account.id])
        : { rows: [] };
      const oneTimeToken = rows[0];
      if (!oneTimeToken || oneTimeToken.consumed_at || new Date(oneTimeToken.expires_at) <= clock() || account.account_status !== "active") {
        throw new ApiError(400, "invalid_token", "Link de segurança inválido ou expirado.");
      }
      await client.query(`update app_auth.${table} set consumed_at = now() where id = $1`, [oneTimeToken.token_id]);
      await client.query(
        `update app_auth.accounts
         set password_hash = $2, password_changed_at = now(), must_activate = $3, session_version = session_version + 1
         where id = $1`,
        [account.id, passwordHash, requiredActivation ? false : account.must_activate],
      );
      await client.query("update app_auth.mfa_challenges set consumed_at = now() where account_id = $1 and consumed_at is null", [account.id]);
      await client.query("update app_auth.refresh_tokens set revoked_at = now() where account_id = $1 and revoked_at is null", [account.id]);
      await client.query("update app_auth.password_reset_tokens set consumed_at = now() where account_id = $1 and consumed_at is null", [account.id]);
      await client.query("update app_auth.activation_tokens set consumed_at = now() where account_id = $1 and consumed_at is null", [account.id]);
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
      const found = await findAccount(client, normalizedLogin);
      const account = found ? await getAccount(client, found.id, { lock: true }) : null;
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
      await client.query("update app_auth.mfa_challenges set consumed_at = now() where account_id = $1 and consumed_at is null", [account.id]);
      await client.query("update app_auth.refresh_tokens set revoked_at = now() where account_id = $1 and revoked_at is null", [account.id]);
      await client.query("update app_auth.password_reset_tokens set consumed_at = now() where account_id = $1 and consumed_at is null", [account.id]);
      await client.query("update app_auth.activation_tokens set consumed_at = now() where account_id = $1 and consumed_at is null", [account.id]);
      const nextAccount = { ...account, session_version: rows[0].session_version };
      const session = await issueSession(client, nextAccount, request, { aal: claims.aal === "aal2" ? "aal2" : "aal1" });
      await recordEvent(client, { accountId: account.id, event: "password_reset", success: true, request, metadata: { source: "authenticated_change" } });
      return session;
    });
  }

  async function issueActivationToken({ login, issuedBy = "manual" }) {
    const normalizedLogin = normalizeLogin(login);
    return withTransaction(pool, config, async (client) => {
      const found = await findAccount(client, normalizedLogin);
      const account = found ? await getAccount(client, found.id, { lock: true }) : null;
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

  async function hasNoPriorCredentials(client, accountId) {
    const { rows } = await client.query(`select password_changed_at is null as no_password_history,
      not exists(select 1 from app_auth.mfa_totp_factors f where f.account_id=a.id and f.revoked_at is null) as no_mfa,
      not exists(select 1 from app_auth.refresh_tokens r where r.account_id=a.id and r.revoked_at is null and r.expires_at>now()) as no_session
      from app_auth.accounts a where a.id=$1`, [accountId]);
    return rows.length === 1 && rows[0].no_password_history === true && rows[0].no_mfa === true && rows[0].no_session === true;
  }

  const activationSecurityUnavailable = () => new ApiError(503, "activation_security_unavailable", "Ativação indisponível.");

  async function issueAdminActivation({ accessToken, tenantId, targetUserId }) {
    if (!config.adminActivationEnabled || !config.adminActivationPage) throw new ApiError(503, "activation_unavailable", "Ativação indisponível.");
    asUuid(tenantId); asUuid(targetUserId);
    return authenticate(accessToken, async ({ account: actor, client }) => {
      await checkAdminActivationSecurity(client, activationSecurityUnavailable);
      let scope = await client.query("select private.anjolav_activation_scope($1::uuid,$2::uuid,$3::uuid,'issue') as allowed", [tenantId, targetUserId, actor.id]);
      if (scope.rows.length !== 1 || scope.rows[0].allowed !== true) throw new ApiError(403, "activation_forbidden", "Ativação não autorizada.");
      const target = await getAccount(client, targetUserId, { lock: true });
      if (!target || target.account_status !== "active" || !target.must_activate || target.password_hash !== null ||
          !await hasNoPriorCredentials(client, target.id)) {
        throw new ApiError(403, "activation_forbidden", "Ativação não autorizada.");
      }
      // Recheck after acquiring the target account lock, immediately before issue.
      scope = await client.query("select private.anjolav_activation_scope($1::uuid,$2::uuid,$3::uuid,'issue') as allowed", [tenantId, targetUserId, actor.id]);
      if (scope.rows.length !== 1 || scope.rows[0].allowed !== true) throw new ApiError(403, "activation_forbidden", "Ativação não autorizada.");
      const rawToken = opaqueToken(32);
      const expiresAt = new Date(clock().getTime() + ADMIN_ACTIVATION_TTL_SECONDS * 1_000);
      await client.query("update app_auth.admin_activation_tokens set consumed_at=now() where account_id=$1 and consumed_at is null", [target.id]);
      await client.query("update app_auth.activation_tokens set consumed_at=now() where account_id=$1 and consumed_at is null", [target.id]);
      await client.query("update app_auth.password_reset_tokens set consumed_at=now() where account_id=$1 and consumed_at is null", [target.id]);
      const issued = await client.query(`insert into app_auth.admin_activation_tokens(account_id,tenant_id,issuer_id,target_session_version,token_hash,expires_at)
        values ($1,$2,$3,$4,$5,$6) returning id`, [target.id, tenantId, actor.id, target.session_version, tokenHash(rawToken, config.authTokenPepper), expiresAt]);
      if (issued.rows.length !== 1) throw new ApiError(503, "activation_unavailable", "Ativação indisponível.");
      await client.query("insert into app_auth.admin_activation_audit(token_id,tenant_id,issuer_id,target_id,event) values ($1,$2,$3,$4,'issued')", [issued.rows[0].id, tenantId, actor.id, target.id]);
      const url = new URL(config.adminActivationPage);
      url.hash = new URLSearchParams({ action: "admin-activate", token: rawToken }).toString();
      return { activationUrl: url.href, expiresAt: expiresAt.toISOString() };
    });
  }

  async function consumeAdminActivation({ token, password, request }) {
    if (!config.adminActivationEnabled) throw new ApiError(503, "activation_unavailable", "Ativação indisponível.");
    const invalid = () => new ApiError(400, "invalid_token", "Link de segurança inválido ou expirado.");
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw invalid();
    const passwordHash = await hashPassword(validatePassword(password));
    return withTransaction(pool, config, async (client) => {
      await checkAdminActivationSecurity(client, activationSecurityUnavailable);
      const hash = tokenHash(token, config.authTokenPepper);
      const lookup = await client.query("select account_id from app_auth.admin_activation_tokens where token_hash=$1", [hash]);
      const target = lookup.rows.length === 1 ? await getAccount(client, lookup.rows[0].account_id, { lock: true }) : null;
      if (!target) throw invalid();
      const { rows } = await client.query(`select id,account_id,tenant_id,issuer_id,target_session_version,expires_at,consumed_at
        from app_auth.admin_activation_tokens where token_hash=$1 and account_id=$2 for update`, [hash, target.id]);
      const row = rows.length === 1 ? rows[0] : null;
      if (!row || row.consumed_at || new Date(row.expires_at) <= clock() || target.account_status !== "active" ||
          !target.must_activate || target.password_hash !== null || row.target_session_version !== target.session_version ||
          !await hasNoPriorCredentials(client, target.id)) throw invalid();
      // The one-time token establishes the target identity for this transaction;
      // no caller-supplied tenant or target is accepted at consumption.
      await setClaims(client, target, { aal: "aal1" });
      const scope = await client.query("select private.anjolav_activation_scope($1::uuid,$2::uuid,null,'consume') as allowed", [row.tenant_id, target.id]);
      if (scope.rows.length !== 1 || scope.rows[0].allowed !== true) throw invalid();
      await client.query("update app_auth.admin_activation_tokens set consumed_at=now() where account_id=$1 and consumed_at is null", [target.id]);
      await client.query(`update app_auth.accounts set password_hash=$2,password_changed_at=now(),must_activate=false,
        session_version=session_version+1 where id=$1`, [target.id, passwordHash]);
      await client.query("update app_auth.mfa_challenges set consumed_at=now() where account_id=$1 and consumed_at is null", [target.id]);
      await client.query("update app_auth.refresh_tokens set revoked_at=now() where account_id=$1 and revoked_at is null", [target.id]);
      await client.query("update app_auth.password_reset_tokens set consumed_at=now() where account_id=$1 and consumed_at is null", [target.id]);
      await client.query("update app_auth.activation_tokens set consumed_at=now() where account_id=$1 and consumed_at is null", [target.id]);
      await client.query("insert into app_auth.admin_activation_audit(token_id,tenant_id,issuer_id,target_id,event) values ($1,$2,$3,$4,'consumed')", [row.id, row.tenant_id, row.issuer_id, target.id]);
      const result = await finishAuthentication(client, { ...target, must_activate: false, session_version: target.session_version + 1 }, request);
      await recordEvent(client, { accountId: target.id, event: "activation", success: true, request });
      return result;
    });
  }

  return {
    activate,
    authenticate,
    changePassword,
    context,
    issueActivationToken,
    issueAdminActivation,
    consumeAdminActivation,
    login,
    logout,
    refresh,
    requestPasswordReset,
    resetPassword,
    startMfaEnrollment,
    verifyMfa,
  };
}
