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

const clientId = '33333333-3333-4333-8333-333333333333';
const launchId = '44444444-4444-4444-8444-444444444444';
const invoiceId = '55555555-5555-4555-8555-555555555555';
const cashRegisterId = '66666666-6666-4666-8666-666666666666';
const issueInput = { tenantId, accessToken: input.accessToken, clientId, start: input.start, end: input.end, launchIds: [launchId], idempotencyKey: 'issue-key-0001' };
const receiveInput = { tenantId, accessToken: input.accessToken, invoiceId, cashRegisterId, amount: '10.00', paymentDate: '2026-01-15', paymentMethod: 'PIX', expectedVersion: 0, idempotencyKey: 'receive-key-0001' };

test('emissão e recebimento válidos permanecem bloqueados antes dos comandos financeiros', async () => {
  const queries = [];
  const client = { async query(sql) {
    queries.push(sql);
    if (sql.includes('anjolav_context_owner')) return { rows: [{ owner_ok: true, bad: '0' }] };
    if (sql.includes('current_user=')) return { rows: [{ api: true, clone: true, actor: true, tenant: true, module: true, area: true, cash: true, rls: true }] };
    return { rows: [] };
  } };
  const service = createIndustrialBillingService({ authService: { async authenticate(_token, callback) { return callback({ client, account: { id: actorId } }); } } });
  for (const [operation, request] of [[service.issue, issueInput], [service.settle, receiveInput]]) {
    queries.length = 0;
    await assert.rejects(operation(request), e => e.status === 503 && e.code === 'billing_security_unavailable');
    assert.equal(queries.some(sql => /(?:insert|update|delete)\s+(?:into\s+|from\s+)?(?:public|private)\./i.test(sql)), false);
    assert.equal(queries.some(sql => sql.includes('pg_advisory_xact_lock')), false);
  }
});

test('comandos recusam entradas financeiras inválidas antes de autenticar', async () => {
  let calls = 0;
  const service = createIndustrialBillingService({ authService: { async authenticate() { calls++; throw new Error('não deveria autenticar'); } } });
  const invalid = [
    [service.issue, { ...issueInput, launchIds: [launchId, launchId.toUpperCase()] }],
    [service.issue, { ...issueInput, start: '2026-02-30' }],
    [service.issue, { ...issueInput, start: '0000-01-01' }],
    [service.issue, { ...issueInput, launchIds: [] }],
    [service.issue, { ...issueInput, unexpected: true }],
    [service.settle, { ...receiveInput, amount: '0.00' }],
    [service.settle, { ...receiveInput, amount: '1.001' }],
    [service.settle, { ...receiveInput, amount: 10 }],
    [service.settle, { ...receiveInput, expectedVersion: -1 }],
    [service.settle, { ...receiveInput, paymentMethod: 'INVALIDO' }],
  ];
  for (const [operation, request] of invalid) await assert.rejects(operation(request), e => e.status === 400);
  assert.equal(calls, 0);
});

test('consultas de clientes e ROLs aplicam os mesmos impedimentos preliminares', async () => {
  const queries = [];
  const client = { async query(sql) {
    if (sql.includes('anjolav_context_owner')) return { rows: [{ owner_ok: true, bad: '0' }] };
    if (sql.includes('current_user=')) return { rows: [{ api: true, clone: true, actor: true, tenant: true, module: true, area: true, cash: true, rls: true }] };
    if (sql.includes('from public.ordens_servico o join')) queries.push(sql);
    return { rows: [] };
  } };
  const service = createIndustrialBillingService({ authService: { async authenticate(_token, callback) { return callback({ client, account: { id: actorId } }); } } });
  await service.clients(input);
  await service.rolls({ ...input, clientId });
  assert.equal(queries.length, 2);
  for (const reason of ['Cliente inativo', 'Origem ou operação não industrial', 'Cliente do lançamento divergente', 'Valor do lançamento divergente', 'ROL pago ou cancelado']) {
    assert.ok(queries.every(query => query.includes(reason)), reason);
  }
});
