import test from 'node:test';
import assert from 'node:assert/strict';
import { createIndustrialBillingService } from '../src/industrial-billing-service.mjs';

const tenantId = '11111111-1111-4111-8111-111111111111';
const actorId = '22222222-2222-4222-8222-222222222222';
const input = { tenantId, accessToken: 'signed-token', start: '2026-01-01', end: '2026-01-31' };
function fixture(overrides = {}) {
  let reads = 0;
  const client = { async query(sql, args) {
    if (sql.includes('anjolav_context_owner')) return { rows: [{ owner_ok: true, bad: '0' }] };
    if (sql.includes('current_user=')) return { rows: [{ api: true, clone: true, actor: true, tenant: true, module: true, area: true, cash: true, rls: true, ...overrides }] };
    if (sql.includes('from public.ordens_servico o join')) { reads++; assert.equal(args[0], tenantId); return { rows: [] }; }
    // guardContext asserts role and signed session context; return the shape it requires.
    if (sql.includes('current_user') || sql.includes('row_security')) return { rows: [{ api: true, rls: true, safe: true, role_ok: true, row_security: 'on', is_api: true }] };
    return { rows: [] };
  } };
  return { service: createIndustrialBillingService({ authService: { async authenticate(token, callback) { assert.equal(token, 'signed-token'); return callback({ client, account: { id: actorId } }); } } }), get reads() { return reads; } };
}
test('consultas não devem retornar dados quando a empresa, área ou módulo forem negados', async () => {
  for (const property of ['tenant', 'area', 'module', 'actor']) {
    const f = fixture({ [property]: false });
    await assert.rejects(f.service.clients(input), e => e.status === 403 || e.statusCode === 403);
    assert.equal(f.reads, 0);
  }
});
test('consultas recusam RLS inativa antes de acessar dados', async () => {
  const f = fixture({ rls: false });
  await assert.rejects(f.service.clients(input), e => e.status === 503 || e.statusCode === 503);
  assert.equal(f.reads, 0);
});

test('consulta autorizada aplica tenant e período e retorna página vazia', async () => {
  const f = fixture();
  assert.deepEqual(await f.service.clients(input), { items: [], total: 0 });
  assert.equal(f.reads, 1);
});
