import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { createAuthService } from "../src/auth-service.mjs";
import { createJwt, generateTotp, hashPassword, tokenHash, verifyJwt } from "../src/crypto.mjs";

const databaseUrl = process.env.CORE_API_TEST_DATABASE_URL;
const enabled = process.env.CORE_API_INTEGRATION_TEST === "1"
  && process.env.CORE_API_TEST_DISPOSABLE === "1"
  && Boolean(databaseUrl);

function config() {
  return {
    appEnvironment: "test",
    appOrigin: "https://dev.example.test",
    authTokenDelivery: "disabled",
    authTokenPepper: "a".repeat(48),
    cookieSecure: true,
    corsOrigins: new Set(["https://dev.example.test"]),
    databaseSsl: false,
    databaseUrl,
    dbLockTimeoutMs: 8_000,
    dbPoolMax: 4,
    dbStatementTimeoutMs: 10_000,
    jwtAccessSecret: "j".repeat(48),
    mfaEncryptionKey: Buffer.alloc(32, 7),
    refreshTokenPepper: "r".repeat(48),
    requestBodyLimitBytes: 65_536,
    requestTimeoutMs: 15_000,
    trustProxy: false,
  };
}

// Intercept one query on one connection to control transaction interleaving.
function gatePool(pool, match, { after = false, observe = false } = {}) {
  let signal, release;
  let used = false;
  const reached = new Promise((resolve) => { signal = resolve; });
  const proceed = new Promise((resolve) => { release = resolve; });
  return {
    reached, release,
    pool: {
      async connect() {
        const client = await pool.connect();
        return {
          release: () => client.release(),
          async query(...args) {
            const pause = !used && match(String(args[0]));
            if (pause) used = true;
            if (pause && observe) {
              const pending = client.query(...args);
              signal(client.processID);
              return pending;
            }
            if (pause && !after) { signal(); await proceed; }
            const result = await client.query(...args);
            if (pause && after) { signal(); await proceed; }
            return result;
          },
        };
      },
    },
  };
}

async function waitForDatabaseLock(owner, pid) {
  const deadline = Date.now() + 4_000;
  while (Date.now() < deadline) {
    const { rows } = await owner.query("select wait_event_type from pg_stat_activity where pid = $1", [pid]);
    if (rows[0]?.wait_event_type === "Lock") return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`connection ${pid} did not wait for the account lock`);
}

const accountLock = (sql) => sql.includes("from app_auth.accounts where id = $1") && sql.includes("for update");
const invalid = (code) => (error) => error?.code === code;

test("API própria autentica uma conta com RLS e contexto PostgreSQL", { skip: !enabled }, async () => {
  const owner = new pg.Pool({ connectionString: databaseUrl });
  const currentDatabase = await owner.query("select current_database() as name");
  assert.equal(currentDatabase.rows[0].name, "anjolav_core_api_test", "teste integrado só pode rodar no banco descartável da API");

  const userId = randomUUID();
  const employeeId = randomUUID();
  const loginName = `api-test-${userId.slice(0, 8)}`;
  const email = `${loginName}@example.test`;
  try {
    await owner.query(`
      create table if not exists public.funcionarios (
        id uuid primary key,
        user_id uuid not null,
        nome text not null,
        cargo text not null,
        email text not null,
        avatar_url text null,
        departamento text null,
        ativo boolean not null default true
      )
    `);
    await owner.query("alter table public.funcionarios enable row level security");
    await owner.query(`
      do $$
      begin
        if not exists (
          select 1 from pg_policies
          where schemaname = 'public' and tablename = 'funcionarios' and policyname = 'funcionarios_current_user'
        ) then
          create policy funcionarios_current_user on public.funcionarios
            for select to anjolav_api using (user_id = auth.uid());
        end if;
      end
      $$
    `);
    await owner.query("grant usage on schema public to anjolav_api");
    await owner.query("grant select on public.funcionarios to anjolav_api");
    await owner.query(`
      create or replace function public.get_my_tenant_context()
      returns jsonb language sql stable as $$
        select jsonb_build_object(
          'activeTenantId', '00000000-0000-4000-8000-000000000001',
          'tenants', jsonb_build_array(jsonb_build_object(
            'id', '00000000-0000-4000-8000-000000000001',
            'name', 'Teste', 'slug', 'teste', 'role', 'admin', 'active', true
          )),
          'platformAdmin', false
        )
      $$
    `);
    await owner.query(`
      create or replace function public.get_my_security_context()
      returns jsonb language sql stable as $$
        select jsonb_build_object(
          'tenantId', '00000000-0000-4000-8000-000000000001',
          'isAdmin', false,
          'requireMfaForAdmins', false,
          'currentAal', coalesce(auth.jwt()->>'aal', 'aal1'),
          'currentSessionId', auth.jwt()->>'sid',
          'sessionVersion', (auth.jwt()->>'sv')::integer,
          'mfaSatisfied', true,
          'policyUpdatedAt', null
        )
      $$
    `);
    await owner.query(
      `insert into app_auth.accounts (id, email, login_name, password_hash, must_activate)
       values ($1, $2, $3, $4, false)`,
      [userId, email, loginName, await hashPassword("Senha!MuitoForte2026")],
    );
    await owner.query(
      `insert into public.funcionarios (id, user_id, nome, cargo, email, ativo)
       values ($1, $2, $3, $4, $5, true)`,
      [employeeId, userId, "Operador de teste", "Operador", email],
    );

    const apiPool = new pg.Pool({ connectionString: databaseUrl });
    try {
      const fixedNow = Date.now();
      const service = createAuthService({ pool: apiPool, config: config(), clock: () => new Date(fixedNow) });
      await assert.rejects(() => service.login({ login: loginName, password: "SenhaIncorreta!2026", request: { ip: "127.0.0.1" } }), (error) => error?.code === "invalid_credentials");
      const failedLogin = await owner.query("select count(*)::int as count from app_auth.login_events where account_id = $1 and event_type = 'login_failure'", [userId]);
      assert.equal(failedLogin.rows[0].count, 1);
      const session = await service.login({ login: loginName, password: "Senha!MuitoForte2026", request: { ip: "127.0.0.1", userAgent: "node-test" } });
      const independentSession = await service.login({ login: loginName, password: "Senha!MuitoForte2026", request: { ip: "127.0.0.1" } });
      assert.equal(session.state, "authenticated");
      assert.equal(session.context.profile.nome, "Operador de teste");
      const context = await service.context(session.accessToken);
      assert.equal(context.tenantContext.activeTenantId, "00000000-0000-4000-8000-000000000001");

      // Concurrent read-only requests do not take exclusive account locks.
      const readGate = gatePool(apiPool, (sql) => sql.includes("from app_auth.accounts where id = $1") && sql.includes("for share"), { after: true });
      const slowReader = createAuthService({ pool: readGate.pool, config: config(), clock: () => new Date(fixedNow) });
      const pendingRead = slowReader.context(session.accessToken);
      try {
        await readGate.reached;
        assert.equal((await service.context(independentSession.accessToken)).profile.nome, "Operador de teste");
      } finally {
        readGate.release();
      }
      assert.equal((await pendingRead).profile.nome, "Operador de teste");

      // Unrelated families remain isolated on ordinary logout and rotation.
      const logoutSession = await service.login({ login: loginName, password: "Senha!MuitoForte2026" });
      const rotatedSession = await service.refresh({ refreshToken: logoutSession.refreshToken });
      await service.logout({ accessToken: logoutSession.accessToken });
      await assert.rejects(() => service.context(logoutSession.accessToken), invalid("invalid_session"));
      await assert.rejects(() => service.refresh({ refreshToken: rotatedSession.refreshToken }), invalid("invalid_session"));
      assert.equal((await service.context(independentSession.accessToken)).profile.nome, "Operador de teste");

      // Another pending challenge must be invalidated by successful enrollment.
      const interruptedEnrollment = await service.startMfaEnrollment({ accessToken: independentSession.accessToken });
      const enrollmentSession = await service.login({ login: loginName, password: "Senha!MuitoForte2026", request: { ip: "127.0.0.1" } });
      const enrollment = await service.startMfaEnrollment({ accessToken: enrollmentSession.accessToken, request: { ip: "127.0.0.1", userAgent: "node-test" } });
      assert.equal(typeof enrollment.challengeToken, "string");
      const acceptedCodes = new Set([-30_000, 0, 30_000].map((offset) => generateTotp(enrollment.secret, { now: fixedNow + offset })));
      const wrongCode = ["000000", "000001", "000002", "000003"].find((code) => !acceptedCodes.has(code));
      await assert.rejects(() => service.verifyMfa({ challengeToken: enrollment.challengeToken, factorId: enrollment.factorId, code: wrongCode, request: { ip: "127.0.0.1" } }), (error) => error?.code === "invalid_mfa_code");
      const failedMfa = await owner.query("select count(*)::int as count from app_auth.login_events where account_id = $1 and event_type = 'mfa_failure'", [userId]);
      assert.equal(failedMfa.rows[0].count, 1);
      assert.equal((await service.context(session.accessToken)).profile.nome, "Operador de teste");
      // The account lock serializes first enrollment against an old AAL1 refresh.
      const enrollGate = gatePool(apiPool, (sql) => sql.includes("set status = 'verified'"), { after: true });
      const oldRefreshGate = gatePool(apiPool, accountLock, { observe: true });
      const gatedEnroll = createAuthService({ pool: enrollGate.pool, config: config(), clock: () => new Date(fixedNow) });
      const gatedRefresh = createAuthService({ pool: oldRefreshGate.pool, config: config(), clock: () => new Date(fixedNow) });
      const confirming = gatedEnroll.verifyMfa({
        challengeToken: enrollment.challengeToken,
        factorId: enrollment.factorId,
        code: generateTotp(enrollment.secret, { now: fixedNow }),
        request: { ip: "127.0.0.1", userAgent: "node-test" },
      });
      let oldRefreshResult;
      try {
        await enrollGate.reached;
        oldRefreshResult = gatedRefresh.refresh({ refreshToken: session.refreshToken }).then((value) => ({ value }), (error) => ({ error }));
        await waitForDatabaseLock(owner, await oldRefreshGate.reached);
      } finally {
        enrollGate.release();
        oldRefreshGate.release();
      }
      const mfaSession = await confirming;
      assert.equal((await oldRefreshResult).error?.code, "invalid_session");
      assert.equal(mfaSession.state, "authenticated");
      assert.equal(mfaSession.context.securityContext.currentAal, "aal2");
      const firstClaims = verifyJwt(mfaSession.accessToken, config().jwtAccessSecret, { audience: "anjolav-api", type: "access", now: Math.floor(fixedNow / 1_000) });
      assert.equal(mfaSession.context.securityContext.currentSessionId, firstClaims.sid);
      assert.equal(mfaSession.context.securityContext.sessionVersion, firstClaims.sv);
      for (const previous of [session, independentSession, enrollmentSession]) {
        await assert.rejects(() => service.context(previous.accessToken), invalid("invalid_session"));
        await assert.rejects(() => service.refresh({ refreshToken: previous.refreshToken }), invalid("invalid_session"));
      }
      await assert.rejects(() => service.verifyMfa({ challengeToken: interruptedEnrollment.challengeToken, factorId: interruptedEnrollment.factorId, code: generateTotp(interruptedEnrollment.secret, { now: fixedNow }) }), invalid("invalid_challenge"));

      // Model a still-valid AAL1 credential left by an older deployment. It
      // cannot register a second factor even if it has the current epoch.
      const sessionVersion = (await owner.query("select session_version from app_auth.accounts where id = $1", [userId])).rows[0].session_version;
      const lowRefresh = `${randomUUID()}${randomUUID()}`;
      const lowToken = await owner.query("insert into app_auth.refresh_tokens (family_id, account_id, token_hash, aal, expires_at, session_version) values ($1, $2, $3, 'aal1', now() + interval '1 day', $4) returning id", [randomUUID(), userId, tokenHash(lowRefresh, config().refreshTokenPepper), sessionVersion]);
      const lowAccess = createJwt({ aal: "aal1", aud: "anjolav-api", exp: Math.floor(fixedNow / 1_000) + 900, iat: Math.floor(fixedNow / 1_000), sid: lowToken.rows[0].id, sub: userId, sv: sessionVersion, typ: "access" }, config().jwtAccessSecret);
      assert.equal((await service.context(lowAccess)).securityContext.currentAal, "aal1");
      await assert.rejects(() => service.startMfaEnrollment({ accessToken: lowAccess }), invalid("mfa_required"));

      // Simulate old enroll challenges that were not invalidated by a previous
      // release, both with an AAL1 origin and without an origin session.
      const staleFactor = await owner.query(`insert into app_auth.mfa_totp_factors (account_id, secret_ciphertext, secret_iv, secret_tag)
        select account_id, secret_ciphertext, secret_iv, secret_tag from app_auth.mfa_totp_factors where id = $1 returning id`, [enrollment.factorId]);
      for (const originId of [lowToken.rows[0].id, null]) {
        const rawChallenge = `${randomUUID()}${randomUUID()}`;
        await owner.query("insert into app_auth.mfa_challenges (account_id, challenge_hash, purpose, expires_at, origin_session_id, session_version) values ($1, $2, 'enroll', now() + interval '5 minutes', $3, $4)", [userId, tokenHash(rawChallenge, config().authTokenPepper), originId, sessionVersion]);
        await assert.rejects(() => service.startMfaEnrollment({ challengeToken: rawChallenge }), invalid("mfa_required"));
        await assert.rejects(() => service.verifyMfa({ challengeToken: rawChallenge, factorId: staleFactor.rows[0].id, code: generateTotp(enrollment.secret, { now: fixedNow }) }), invalid("mfa_required"));
      }

      // AAL2 can enroll an additional factor, which advances the epoch and
      // invalidates the old AAL2, AAL1 and pending login challenges alike.
      const oldLoginChallenge = await service.login({ login: loginName, password: "Senha!MuitoForte2026" });
      const additional = await service.startMfaEnrollment({ accessToken: mfaSession.accessToken });
      await assert.rejects(() => service.startMfaEnrollment({ accessToken: lowAccess }), invalid("mfa_required"));
      const secondSession = await service.verifyMfa({ challengeToken: additional.challengeToken, factorId: additional.factorId, code: generateTotp(additional.secret, { now: fixedNow }) });
      assert.equal(secondSession.context.securityContext.currentAal, "aal2");
      const secondClaims = verifyJwt(secondSession.accessToken, config().jwtAccessSecret, { audience: "anjolav-api", type: "access", now: Math.floor(fixedNow / 1_000) });
      assert.equal(secondClaims.sv, firstClaims.sv + 1);
      assert.equal(secondSession.context.securityContext.currentSessionId, secondClaims.sid);
      assert.equal(secondSession.context.securityContext.sessionVersion, secondClaims.sv);
      await assert.rejects(() => service.context(mfaSession.accessToken), invalid("invalid_session"));
      await assert.rejects(() => service.refresh({ refreshToken: mfaSession.refreshToken }), invalid("invalid_session"));
      await assert.rejects(() => service.context(lowAccess), invalid("invalid_session"));
      await assert.rejects(() => service.refresh({ refreshToken: lowRefresh }), invalid("invalid_session"));
      await assert.rejects(() => service.verifyMfa({ challengeToken: oldLoginChallenge.challengeToken, factorId: oldLoginChallenge.factorId, code: generateTotp(enrollment.secret, { now: fixedNow + 30_000 }) }), invalid("invalid_challenge"));

      const next = await service.refresh({ refreshToken: secondSession.refreshToken, request: { ip: "127.0.0.1", userAgent: "node-test" } });
      assert.equal((await service.context(secondSession.accessToken)).profile.nome, "Operador de teste");
      await assert.rejects(() => service.refresh({ refreshToken: secondSession.refreshToken }), invalid("invalid_session"));
      await assert.rejects(() => service.refresh({ refreshToken: next.refreshToken }), invalid("invalid_session"));
      await assert.rejects(() => service.context(next.accessToken), invalid("invalid_session"));

      // The existing factor ID must be returned for the client's verify call.
      const later = fixedNow + 60_000;
      const laterService = createAuthService({ pool: apiPool, config: config(), clock: () => new Date(later) });
      const required = await laterService.login({ login: loginName, password: "Senha!MuitoForte2026" });
      assert.equal(required.state, "mfa_required");
      assert.equal(required.factorId, additional.factorId);
      const verified = await laterService.verifyMfa({ challengeToken: required.challengeToken, factorId: required.factorId, code: generateTotp(additional.secret, { now: later }) });
      assert.equal(verified.state, "authenticated");
      assert.equal(verified.context.securityContext.currentAal, "aal2");
      const pendingLogin = await laterService.login({ login: loginName, password: "Senha!MuitoForte2026" });
      await laterService.logout({ accessToken: verified.accessToken, all: true });
      await assert.rejects(() => laterService.verifyMfa({ challengeToken: pendingLogin.challengeToken, factorId: pendingLogin.factorId, code: generateTotp(additional.secret, { now: later + 30_000 }) }), invalid("invalid_challenge"));

      // Legacy challenges without an issuance epoch cannot be trusted.
      const legacy = await laterService.login({ login: loginName, password: "Senha!MuitoForte2026" });
      await owner.query("update app_auth.mfa_challenges set session_version = null where account_id = $1 and consumed_at is null", [userId]);
      await assert.rejects(() => laterService.verifyMfa({ challengeToken: legacy.challengeToken, factorId: legacy.factorId, code: generateTotp(additional.secret, { now: later + 30_000 }) }), invalid("invalid_challenge"));

      await owner.query("update app_auth.mfa_totp_factors set revoked_at = now() where account_id = $1 and revoked_at is null", [userId]);
      const login = () => service.login({ login: loginName, password: "Senha!MuitoForte2026" });
      const beforePasswordChange = await login();
      const pendingEnrollment = await service.startMfaEnrollment({ accessToken: beforePasswordChange.accessToken });
      const changed = await service.changePassword({ accessToken: beforePasswordChange.accessToken, currentPassword: "Senha!MuitoForte2026", password: "Temporaria!Senha2026" });
      await assert.rejects(() => service.verifyMfa({ challengeToken: pendingEnrollment.challengeToken, factorId: pendingEnrollment.factorId, code: generateTotp(pendingEnrollment.secret, { now: fixedNow }) }), invalid("invalid_challenge"));
      await service.changePassword({ accessToken: changed.accessToken, currentPassword: "Temporaria!Senha2026", password: "Senha!MuitoForte2026" });

      // An unrevoked refresh from a prior security epoch cannot be renewed.
      const staleRefresh = await login();
      await owner.query("update app_auth.accounts set session_version = session_version + 1 where id = $1", [userId]);
      await assert.rejects(() => service.refresh({ refreshToken: staleRefresh.refreshToken }), invalid("invalid_session"));

      // A rotation holds the account lock while logout waits on that same lock.
      const beforeRotation = await login();
      const rotateGate = gatePool(apiPool, (sql) => sql.includes("set revoked_at = now(), last_seen_at = now()"), { after: true });
      const logoutGate = gatePool(apiPool, accountLock, { observe: true });
      const rotateService = createAuthService({ pool: rotateGate.pool, config: config(), clock: () => new Date(fixedNow) });
      const logoutService = createAuthService({ pool: logoutGate.pool, config: config(), clock: () => new Date(fixedNow) });
      const rotating = rotateService.refresh({ refreshToken: beforeRotation.refreshToken });
      let loggingOut;
      try {
        await rotateGate.reached;
        loggingOut = logoutService.logout({ accessToken: beforeRotation.accessToken });
        await waitForDatabaseLock(owner, await logoutGate.reached);
      } finally {
        rotateGate.release();
        logoutGate.release();
      }
      const rotated = await rotating;
      await loggingOut;
      await assert.rejects(() => service.refresh({ refreshToken: rotated.refreshToken }), invalid("invalid_session"));
      await assert.rejects(() => service.context(rotated.accessToken), invalid("invalid_session"));

      // Concurrent reuse of the same refresh token revokes the winner's family.
      const duplicate = await login();
      const firstGate = gatePool(apiPool, (sql) => sql.includes("set revoked_at = now(), last_seen_at = now()"), { after: true });
      const secondGate = gatePool(apiPool, accountLock, { observe: true });
      const firstService = createAuthService({ pool: firstGate.pool, config: config(), clock: () => new Date(fixedNow) });
      const secondService = createAuthService({ pool: secondGate.pool, config: config(), clock: () => new Date(fixedNow) });
      const firstRefresh = firstService.refresh({ refreshToken: duplicate.refreshToken });
      let secondRefresh;
      try {
        await firstGate.reached;
        secondRefresh = secondService.refresh({ refreshToken: duplicate.refreshToken }).then((value) => ({ value }), (error) => ({ error }));
        await waitForDatabaseLock(owner, await secondGate.reached);
      } finally {
        firstGate.release();
        secondGate.release();
      }
      const firstResult = await firstRefresh;
      assert.equal((await secondRefresh).error?.code, "invalid_session");
      await assert.rejects(() => service.refresh({ refreshToken: firstResult.refreshToken }), invalid("invalid_session"));

      // Login has checked the old password but waits until after its change to
      // acquire the account lock and must revalidate the observed hash.
      const passwordSession = await login();
      const staleResetToken = `${randomUUID()}${randomUUID()}`;
      const staleActivationToken = `${randomUUID()}${randomUUID()}`;
      await owner.query("insert into app_auth.password_reset_tokens (account_id, token_hash, expires_at) values ($1, $2, now() + interval '10 minutes')", [userId, tokenHash(staleResetToken, config().authTokenPepper)]);
      await owner.query("insert into app_auth.activation_tokens (account_id, token_hash, expires_at) values ($1, $2, now() + interval '10 minutes')", [userId, tokenHash(staleActivationToken, config().authTokenPepper)]);
      const loginGate = gatePool(apiPool, accountLock);
      const delayedLoginService = createAuthService({ pool: loginGate.pool, config: config(), clock: () => new Date(fixedNow) });
      const staleResult = delayedLoginService.login({ login: loginName, password: "Senha!MuitoForte2026" }).then((value) => ({ value }), (error) => ({ error }));
      try {
        await loginGate.reached;
        await service.changePassword({ accessToken: passwordSession.accessToken, currentPassword: "Senha!MuitoForte2026", password: "Outra!SenhaForte2026" });
      } finally {
        loginGate.release();
      }
      assert.equal((await staleResult).error?.code, "invalid_credentials");
      await assert.rejects(() => service.resetPassword({ token: staleResetToken, password: "Tentativa!Senha2026" }), invalid("invalid_token"));
      await assert.rejects(() => service.activate({ token: staleActivationToken, password: "Tentativa!Senha2026" }), invalid("invalid_token"));
      await assert.rejects(() => login(), invalid("invalid_credentials"));
      const newLogin = () => service.login({ login: loginName, password: "Outra!SenhaForte2026" });

      // MFA enrollment wins the account lock before logout. Logout with the
      // old epoch fails and the newly issued AAL2 session remains valid.
      const origin = await newLogin();
      const upgrade = await service.startMfaEnrollment({ accessToken: origin.accessToken });
      const mfaGate = gatePool(apiPool, (sql) => sql.includes("select exists (") && sql.includes("app_auth.refresh_tokens issued"), { after: true });
      const mfaLogoutGate = gatePool(apiPool, accountLock, { observe: true });
      const mfaService = createAuthService({ pool: mfaGate.pool, config: config(), clock: () => new Date(fixedNow) });
      const mfaLogoutService = createAuthService({ pool: mfaLogoutGate.pool, config: config(), clock: () => new Date(fixedNow) });
      const verifying = mfaService.verifyMfa({ challengeToken: upgrade.challengeToken, factorId: upgrade.factorId, code: generateTotp(upgrade.secret, { now: fixedNow }) });
      let logoutDuringMfa;
      try {
        await mfaGate.reached;
        logoutDuringMfa = mfaLogoutService.logout({ accessToken: origin.accessToken }).then((value) => ({ value }), (error) => ({ error }));
        await waitForDatabaseLock(owner, await mfaLogoutGate.reached);
      } finally {
        mfaGate.release();
        mfaLogoutGate.release();
      }
      const upgraded = await verifying;
      assert.equal((await logoutDuringMfa).error?.code, "invalid_session");
      assert.equal((await service.context(upgraded.accessToken)).securityContext.currentAal, "aal2");
      await service.logout({ accessToken: upgraded.accessToken });
      await assert.rejects(() => service.refresh({ refreshToken: upgraded.refreshToken }), invalid("invalid_session"));

      // An expired, signed bearer plus its own refresh token can log out, but
      // another family's token cannot be used to revoke this session.
      await owner.query("update app_auth.mfa_totp_factors set revoked_at = now() where account_id = $1 and revoked_at is null", [userId]);
      const expiring = await newLogin();
      const other = await newLogin();
      const expiredService = createAuthService({ pool: apiPool, config: config(), clock: () => new Date(fixedNow + 16 * 60_000) });
      await assert.rejects(() => expiredService.logout({ accessToken: expiring.accessToken, refreshToken: other.refreshToken }), invalid("invalid_session"));
      await expiredService.logout({ accessToken: expiring.accessToken, refreshToken: expiring.refreshToken });
      await assert.rejects(() => service.refresh({ refreshToken: expiring.refreshToken }), invalid("invalid_session"));
      assert.equal((await service.context(other.accessToken)).profile.nome, "Operador de teste");

      // A one-time password reset also invalidates the previous sessions and
      // pending MFA challenges, while preserving its newly issued session.
      const resetChallenge = await service.startMfaEnrollment({ accessToken: other.accessToken });
      const resetToken = `${randomUUID()}${randomUUID()}`;
      await owner.query("insert into app_auth.password_reset_tokens (account_id, token_hash, expires_at) values ($1, $2, now() + interval '10 minutes')", [userId, tokenHash(resetToken, config().authTokenPepper)]);
      const reset = await service.resetPassword({ token: resetToken, password: "Nova!SenhaReset2026" });
      assert.equal(reset.state, "authenticated");
      await assert.rejects(() => service.context(other.accessToken), invalid("invalid_session"));
      await assert.rejects(() => service.verifyMfa({ challengeToken: resetChallenge.challengeToken, factorId: resetChallenge.factorId, code: generateTotp(resetChallenge.secret, { now: fixedNow }) }), invalid("invalid_challenge"));
      await assert.rejects(() => service.resetPassword({ token: resetToken, password: "Nova!SenhaReset2026" }), invalid("invalid_token"));
      assert.equal((await service.context(reset.accessToken)).profile.nome, "Operador de teste");

      // Required first-time enrollment initiated by a login challenge, with no
      // origin session, still succeeds and returns an AAL2 security context.
      await owner.query(`create or replace function public.get_my_security_context()
        returns jsonb language sql stable as $$ select jsonb_build_object(
          'tenantId', '00000000-0000-4000-8000-000000000001', 'isAdmin', true,
          'requireMfaForAdmins', true, 'currentAal', coalesce(auth.jwt()->>'aal', 'aal1'),
          'currentSessionId', auth.jwt()->>'sid', 'sessionVersion', (auth.jwt()->>'sv')::integer,
          'mfaSatisfied', auth.jwt()->>'aal' = 'aal2') $$`);
      const bootstrap = await service.login({ login: loginName, password: "Nova!SenhaReset2026" });
      assert.equal(bootstrap.state, "mfa_enrollment_required");
      const firstFactor = await service.startMfaEnrollment({ challengeToken: bootstrap.challengeToken });
      const firstMfa = await service.verifyMfa({ challengeToken: bootstrap.challengeToken, factorId: firstFactor.factorId, code: generateTotp(firstFactor.secret, { now: fixedNow }) });
      assert.equal(firstMfa.context.securityContext.currentAal, "aal2");
      assert.equal(firstMfa.context.securityContext.mfaSatisfied, true);
      await assert.rejects(() => service.context(reset.accessToken), invalid("invalid_session"));
      await assert.rejects(() => service.refresh({ refreshToken: reset.refreshToken }), invalid("invalid_session"));


    } finally {
      await apiPool.end();
    }
  } finally {
    await owner.end();
  }
});
