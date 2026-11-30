import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { createAuthService } from "../src/auth-service.mjs";
import { generateTotp, hashPassword } from "../src/crypto.mjs";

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
    dbLockTimeoutMs: 2_000,
    dbPoolMax: 4,
    dbStatementTimeoutMs: 8_000,
    jwtAccessSecret: "j".repeat(48),
    mfaEncryptionKey: Buffer.alloc(32, 7),
    refreshTokenPepper: "r".repeat(48),
    requestBodyLimitBytes: 65_536,
    requestTimeoutMs: 15_000,
    trustProxy: false,
  };
}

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
      const service = createAuthService({ pool: apiPool, config: config() });
      const session = await service.login({ login: loginName, password: "Senha!MuitoForte2026", request: { ip: "127.0.0.1", userAgent: "node-test" } });
      assert.equal(session.state, "authenticated");
      assert.equal(session.context.profile.nome, "Operador de teste");
      const context = await service.context(session.accessToken);
      assert.equal(context.tenantContext.activeTenantId, "00000000-0000-4000-8000-000000000001");

      const enrollment = await service.startMfaEnrollment({ accessToken: session.accessToken, request: { ip: "127.0.0.1", userAgent: "node-test" } });
      assert.equal(typeof enrollment.challengeToken, "string");
      const mfaSession = await service.verifyMfa({
        challengeToken: enrollment.challengeToken,
        factorId: enrollment.factorId,
        code: generateTotp(enrollment.secret),
        request: { ip: "127.0.0.1", userAgent: "node-test" },
      });
      assert.equal(mfaSession.state, "authenticated");

      const next = await service.refresh({ refreshToken: mfaSession.refreshToken, request: { ip: "127.0.0.1", userAgent: "node-test" } });
      assert.equal(typeof next.accessToken, "string");
      await service.logout({ accessToken: next.accessToken, refreshToken: next.refreshToken, request: { ip: "127.0.0.1", userAgent: "node-test" }, all: true });
      await assert.rejects(() => service.context(next.accessToken), (error) => error?.code === "invalid_session");
    } finally {
      await apiPool.end();
    }
  } finally {
    await owner.end();
  }
});
