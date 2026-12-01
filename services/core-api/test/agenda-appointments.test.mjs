import assert from 'node:assert/strict';
import test from 'node:test';
import { createAgendaService } from '../src/agenda-service.mjs';
import { createApiServer } from '../src/http.mjs';

const tenant = '11111111-1111-4111-8111-111111111111';
const actor = '22222222-2222-4222-8222-222222222222';
const base = { tenantId: tenant, area: 'residencial', start: '2026-02-01', end: '2026-03-02', pendingOnly: true, type: 'retirada', page: 2, size: 1 };
function fixture(security = {}, rows = [{ id: 'one' }, { id: 'two' }]) {
  const queries = [];
  const client = { async query(sql, params) {
    queries.push({ sql, params });
    if (sql.startsWith('set local')) return { rows: [] };
    if (sql.includes('as owner_ok')) return { rows: [{ owner_ok: true, bad: '0' }] };
    if (sql.includes('as dev_database')) return { rows: [{ api: true, dev_database: true, rls: true, actor: true, tenant: params[1] === tenant, module: true, area: true, ...security }] };
    if (sql.includes('from public.agendamentos')) return { rows };
    throw Error('Unexpected query');
  } };
  const authService = { async authenticate(token, cb, options) {
    if (token !== 'valid') throw Object.assign(new Error('invalid session'), { status: 401 });
    assert.equal(options.readOnly, true);
    return cb({ client, account: { id: actor } });
  } };
  return { service: createAgendaService({ authService }), queries };
}
test('consulta agendamentos com empresa, área, tipo, pendências e paginação', async () => {
  const f = fixture();
  assert.deepEqual(await f.service.appointments({ ...base, accessToken: 'valid' }), { items: [{ id: 'one' }], page: 2, hasMore: true });
  const query = f.queries.at(-1);
  assert.deepEqual(query.params, [tenant, actor, 'residencial', '2026-02-01', '2026-03-02', true, 'retirada', 2, 1]);
  assert.match(query.sql, /a\.tenant_id=private\.current_tenant_id\(\)/);
  assert.match(query.sql, /c\.tenant_id=a\.tenant_id/);
  assert.match(query.sql, /m\.tenant_id=a\.tenant_id/);
  assert.match(query.sql, /private\.can_access_area\(\$3::text\)/);
  assert.deepEqual(f.queries.find(q => q.sql.includes('as dev_database')).params[3], ['public.agendamentos', 'public.clientes', 'public.motoristas']);
});
test('empresa, usuário, módulo, área e segurança são exigidos antes de ler', async () => {
  for (const [field, status] of Object.entries({ actor: 403, tenant: 403, module: 403, area: 403, api: 503, dev_database: 503, rls: 503 })) {
    const f = fixture({ [field]: false });
    await assert.rejects(f.service.appointments({ ...base, accessToken: 'valid' }), error => error.status === status);
    assert.equal(f.queries.some(q => q.sql.includes('from public.agendamentos')), false);
  }
  const f = fixture();
  await assert.rejects(f.service.appointments({ ...base, tenantId: actor, accessToken: 'valid' }), error => error.status === 403);
  await assert.rejects(f.service.appointments({ ...base, accessToken: 'bad' }), error => error.status === 401);
});
test('parâmetros inválidos são rejeitados antes de acessar o banco', async () => {
  for (const value of [{ area: 'central' }, { start: '2026-02-30' }, { end: '2028-01-01' }, { type: 'x' }, { size: 101 }, { page: 0 }, { pendingOnly: 'true' }, { actor }]) {
    const f = fixture();
    await assert.rejects(f.service.appointments({ ...base, ...value, accessToken: 'valid' }), error => error.status === 400);
    assert.equal(f.queries.length, 0);
  }
});
test('HTTP exige bearer e recusa token no corpo', async () => {
  const f = fixture();
  const config = { cookieSecure: false, corsOrigins: new Set(), requestBodyLimitBytes: 4096, requestTimeoutMs: 5000, trustProxy: false };
  const server = createApiServer({ auth: {}, agenda: f.service, config, pool: {}, logger: { info() {}, error() {} } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/v1/agenda/appointments/list`;
    const post = (body, token) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    assert.equal((await post(base)).status, 401);
    assert.equal((await post({ ...base, accessToken: 'valid' }, 'valid')).status, 400);
    const result = await post(base, 'valid');
    assert.equal(result.status, 200);
    assert.equal((await result.json()).data.hasMore, true);
  } finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
});
