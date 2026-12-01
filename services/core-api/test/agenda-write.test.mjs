import assert from 'node:assert/strict';
import test from 'node:test';
import { createAgendaWriteService } from '../src/agenda-write-service.mjs';
import { createApiServer } from '../src/http.mjs';

const tenantId = '11111111-1111-4111-8111-111111111111';
const actor = '22222222-2222-4222-8222-222222222222';
const id = '33333333-3333-4333-8333-333333333333';
const base = { tenantId, area: 'residencial', id, revision: '2026-01-01 12:30:45.123456+00', action: 'reschedule', data: { date: '2026-02-01', time: '09:30' } };
function fixture({ security = {}, access = {}, ready = true, rows = [{ id }] } = {}) {
  const queries = [];
  const client = { async query(sql, params) {
    queries.push({ sql, params });
    if (sql.startsWith('set local')) return { rows: [] };
    if (sql.includes('as installed')) return { rows: [{ clone: true, api: true, restricted: true, rls: true, installed: true, ...security }] };
    if (sql.includes('as owner_ok')) return { rows: [{ owner_ok: true, bad: '0' }] };
    if (sql.includes('agenda_write_ready_dev() as ok')) return { rows: [{ ok: ready }] };
    if (sql.includes('as actor')) return { rows: [{ actor: true, tenant: params[1] === tenantId, module: true, area: true, ...access }] };
    if (sql.includes('update public.agendamentos')) return { rows };
    throw new Error('Unexpected query');
  } };
  return { queries, service: createAgendaWriteService({ authService: { async authenticate(token, fn, options) {
    assert.equal(options.readOnly, false);
    if (token !== 'valid') throw Object.assign(new Error('invalid session'), { status: 401 });
    return fn({ client, account: { id: actor } });
  } } }) };
}
test('alterações aceitas preservam a transação, identidade, escopo e revisão', async () => {
  for (const input of [base, { ...base, action: 'observe', data: { notes: 'Observação' } }, { ...base, action: 'cancel', data: { reason: 'Cliente pediu' } }]) {
    const f = fixture();
    assert.deepEqual(await f.service.change({ ...input, accessToken: 'valid' }), { id });
    const update = f.queries.at(-1);
    assert.deepEqual(update.params.slice(0, 5), [id, tenantId, actor, 'residencial', base.revision]);
    for (const rule of [/a\.tenant_id=private\.current_tenant_id\(\)/, /c\.tenant_id=a\.tenant_id/, /auth\.uid\(\)=\$3::uuid/, /private\.has_any_module_access/, /private\.can_access_area\(c\.classificacao::text\)/, /a\.updated_at::text=\$5/, /status not in \('cancelado','realizado'\)/]) assert.match(update.sql, rule);
  }
});
test('sem clone, RLS, papel restrito ou prontidão, nenhuma escrita ocorre', async () => {
  for (const key of ['clone', 'api', 'restricted', 'rls', 'installed']) {
    const f = fixture({ security: { [key]: false } });
    await assert.rejects(f.service.change({ ...base, accessToken: 'valid' }), e => e.status === 503);
    assert.equal(f.queries.some(q => q.sql.includes('update public.agendamentos')), false);
  }
  const f = fixture({ ready: false });
  await assert.rejects(f.service.change({ ...base, accessToken: 'valid' }), e => e.status === 503);
});
test('usuário, empresa, módulo e área negados não chegam à escrita', async () => {
  for (const key of ['actor', 'tenant', 'module', 'area']) {
    const f = fixture({ access: { [key]: false } });
    await assert.rejects(f.service.change({ ...base, accessToken: 'valid' }), e => e.status === 403);
    assert.equal(f.queries.some(q => q.sql.includes('update public.agendamentos')), false);
  }
  const f = fixture();
  await assert.rejects(f.service.change({ ...base, tenantId: actor, accessToken: 'valid' }), e => e.status === 403);
  await assert.rejects(f.service.change({ ...base, accessToken: 'bad' }), e => e.status === 401);
});
test('revisão obsoleta, registro invisível e situação terminal resultam em conflito', async () => {
  const f = fixture({ rows: [] });
  await assert.rejects(f.service.change({ ...base, accessToken: 'valid' }), e => e.status === 409);
});
test('rejeita campos extras, datas, horas e ações inválidas antes da autenticação', async () => {
  const cases = [{ id: 'invalid' }, { area: 'central' }, { revision: 'garbage' }, { action: 'complete' }, { data: { date: '2026-02-30', time: null } }, { data: { date: '2026-01-01', time: '25:00' } }, { action: 'observe', data: { notes: 'x'.repeat(4001) } }, { action: 'cancel', data: { reason: 'x\0' } }, { actor }];
  for (const c of cases) {
    const f = fixture();
    await assert.rejects(f.service.change({ ...base, ...c, accessToken: 'valid' }), e => e.status === 400);
    assert.equal(f.queries.length, 0);
  }
});
test('rota exige bearer, não aceita token no corpo e permanece fechada sem serviço', async () => {
  const f = fixture();
  const config = { cookieSecure: false, corsOrigins: new Set(), requestBodyLimitBytes: 4096, requestTimeoutMs: 5000, trustProxy: false };
  for (const agendaWrites of [null, f.service]) {
    const server = createApiServer({ auth: {}, agendaWrites, config, pool: {}, logger: { info() {}, error() {} } });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const url = `http://127.0.0.1:${server.address().port}/v1/agenda/appointments/change`;
      const post = (body, token) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
      assert.equal((await post(base)).status, 401);
      assert.equal((await post(base, 'valid')).status, agendaWrites ? 200 : 404);
      if (agendaWrites) assert.equal((await post({ ...base, accessToken: 'valid' }, 'valid')).status, 400);
    } finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  }
});
