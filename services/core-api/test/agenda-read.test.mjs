import assert from "node:assert/strict";
import test from "node:test";
import { createAgendaService } from "../src/agenda-service.mjs";
import { createApiServer } from "../src/http.mjs";
import { loadConfig } from "../src/config.mjs";

const tenantId = '11111111-1111-4111-8111-111111111111';
const otherTenant = '22222222-2222-4222-8222-222222222222';
const actorId = '33333333-3333-4333-8333-333333333333';
const input = { tenantId, start: '2026-02-01', end: '2026-02-28', incompleteOnly: false };
function fixture(overrides = {}) {
  const queries = [];
  const client = { async query(sql, params) {
    queries.push({ sql, params });
    if (sql.startsWith('set local')) return { rows: [] };
    if (sql.includes('as owner_ok')) return { rows: [{ owner_ok: true, bad: '0' }] };
    if (sql.includes('as clone')) return { rows: [{ api: true, clone: true, rls: true, actor: true, tenant: params[1] === tenantId, module: true, ...overrides.security }] };
    if (sql.includes('from public.eventos_agenda')) return { rows: overrides.rows ?? [{ id: 'event-1', titulo: 'Reunião', data_evento: '2026-02-01' }] };
    throw Error('Unexpected query');
  } };
  const authService = { async authenticate(token, callback, options) {
    if (token !== 'valid') throw Object.assign(new Error('invalid'), { status: 401 });
    assert.equal(options.readOnly, true);
    return callback({ client, account: { id: actorId } });
  } };
  return { queries, service: createAgendaService({ authService }) };
}

test('agenda consulta período e pendências com identidade e empresa na transação', async () => {
  const f = fixture({ rows: [{ id: 'first' }, { id: 'next' }] });
  const result = await f.service.list({ ...input, accessToken: 'valid', incompleteOnly: true, size: 1, page: 2 });
  assert.deepEqual(result, { items: [{ id: 'first' }], page: 2, hasMore: true });
  const query = f.queries.at(-1);
  assert.deepEqual(query.params, [tenantId, actorId, '2026-02-01', '2026-02-28', true, 2, 1]);
  assert.match(query.sql, /e\.tenant_id=private\.current_tenant_id\(\)/);
  assert.match(query.sql, /e\.concluido=false/);
  assert.match(query.sql, /row_security_active/);
});

test('agenda nega empresa diferente, falta de permissão e condições de segurança', async () => {
  for (const security of [{ actor: false }, { tenant: false }, { module: false }, { api: false }, { rls: false }, { clone: false }]) {
    const f = fixture({ security });
    await assert.rejects(f.service.list({ ...input, accessToken: 'valid' }), e => [403, 503].includes(e.status));
    assert.equal(f.queries.some(q => q.sql.includes('from public.eventos_agenda')), false);
  }
  const f = fixture();
  await assert.rejects(f.service.list({ ...input, tenantId: otherTenant, accessToken: 'valid' }), e => e.status === 403);
  await assert.rejects(f.service.list({ ...input, accessToken: 'invalid' }), e => e.status === 401);
});

test('agenda rejeita parâmetros inválidos antes da consulta', async () => {
  const invalid = [{ start: '2026-02-30' }, { end: '2025-12-31' }, { end: '2028-01-01' }, { size: 101 }, { page: 0 }, { incompleteOnly: 'true' }, { actorId }];
  for (const value of invalid) {
    const f = fixture();
    await assert.rejects(f.service.list({ ...input, ...value, accessToken: 'valid' }), e => e.status === 400);
    assert.equal(f.queries.length, 0);
  }
});

test('rota exige bearer e não aceita token no corpo', async () => {
  const f = fixture();
  const config = { cookieSecure: false, corsOrigins: new Set(), requestBodyLimitBytes: 4096, requestTimeoutMs: 5000, trustProxy: false };
  const server = createApiServer({ auth: {}, agenda: f.service, config, pool: {}, logger: { info() {}, error() {} } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/v1/agenda/events/list`;
    const post = (body, token) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    assert.equal((await post(input)).status, 401);
    assert.equal((await post({ ...input, accessToken: 'valid' }, 'valid')).status, 400);
    const res = await post(input, 'valid');
    assert.equal(res.status, 200);
    assert.equal((await res.json()).data.items[0].titulo, 'Reunião');
  } finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
});

test('agenda é opt-in e restrita a development', () => {
  const env = { ANJOLAV_APP_ENV: 'development', APP_ORIGIN: 'http://localhost:5173', DATABASE_URL: 'postgresql://user:password@localhost:5432/localdb', AUTH_TOKEN_PEPPER: 'a'.repeat(48), JWT_ACCESS_SECRET: 'b'.repeat(48), MFA_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'), REFRESH_TOKEN_PEPPER: 'c'.repeat(48) };
  assert.equal(loadConfig(env).agendaReadEnabled, false);
  assert.equal(loadConfig(env).agendaWriteEnabled, false);
  assert.throws(() => loadConfig({ ...env, ANJOLAV_AGENDA_WRITE_ENABLED: 'true' }), /Escrita da agenda exige/);
  assert.equal(loadConfig({ ...env, ANJOLAV_AGENDA_READ_ENABLED: 'true', ANJOLAV_AGENDA_WRITE_ENABLED: 'true' }).agendaWriteEnabled, true);
  assert.throws(() => loadConfig({ ...env, ANJOLAV_APP_ENV: 'production', ANJOLAV_AGENDA_WRITE_ENABLED: 'true' }), /Escrita da agenda exige/);
  assert.equal(loadConfig({ ...env, ANJOLAV_AGENDA_READ_ENABLED: 'true' }).agendaReadEnabled, true);
  assert.throws(() => loadConfig({ ...env, ANJOLAV_APP_ENV: 'production', ANJOLAV_AGENDA_READ_ENABLED: 'true' }), /agenda exige development/);
});
