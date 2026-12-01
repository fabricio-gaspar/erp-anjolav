import assert from 'node:assert/strict';
import test from 'node:test';
import { createPdvService } from '../src/pdv-service.mjs';
import { createApiServer } from '../src/http.mjs';

const tenantId = '00000000-0000-4000-8000-000000000001';
const actorId = '00000000-0000-4000-8000-000000000002';
const orderId = '00000000-0000-4000-8000-000000000003';
const clientId = '00000000-0000-4000-8000-000000000004';
const paymentId = '00000000-0000-4000-8000-000000000005';
const scope = { tenantId, area: 'residencial' };
const payment = { id: paymentId, metodo: 'PIX', provedor: 'MANUAL', status: 'CONFIRMADO', valor: 12.5 };
const logger = { info() {}, error() {} };

function fixture({ security = {}, admin = false, orderVisible = true, clientVisible = true, payments = [payment], tokenValid = true } = {}) {
  const queries = [];
  const client = { async query(sql, params) {
    queries.push({ sql, params });
    if (sql.startsWith('set local')) return { rows: [] };
    if (sql.includes('as owner_ok')) return { rows: [{ owner_ok: true, bad: '0' }] };
    if (sql.includes('as dev_database')) return { rows: [{ api: true, dev_database: true, actor: true, tenant: true, module: true, area: true, rls: true, ...security }] };
    if (sql.includes('as payments')) return { rows: orderVisible ? [{ admin, payments }] : [] };
    if (sql.includes('as credit')) return { rows: clientVisible ? [{ credit: { saldo: 25.5, lancamentos: [{ id: paymentId, tipo: 'CREDITO', valor: 25.5, saldoApos: 25.5, formaPagamento: 'PIX', descricao: 'Teste', rolId: null, criadoEm: '2026-01-01T00:00:00Z' }] } }] : [] };
    throw Error('Unexpected SQL');
  } };
  const authService = { async authenticate(token, callback, options) {
    if (!tokenValid || token !== 'valid') throw Object.assign(new Error('invalid'), { status: 401 });
    assert.equal(options.readOnly, true);
    return callback({ account: { id: actorId }, client });
  } };
  return { queries, authService, pdv: createPdvService({ authService, financialReadsEnabled: true }) };
}

test('PDV: consultas preservam contrato financeiro, ator autenticado e acesso administrativo', async () => {
  const f = fixture({ admin: true, payments: [payment, { ...payment, id: clientId, provedor: 'ASAAS' }, { ...payment, id: orderId, metodo: 'FIDELIDADE' }] });
  const result = await f.pdv.listPayments({ ...scope, orderId, accessToken: 'valid' });
  assert.deepEqual(result.payments.map(p => [p.canReverse, p.canEdit, p.reversalUnavailableReason]), [
    [true, true, undefined], [false, false, 'Exige estorno no provedor externo'], [false, false, 'Exige reversão específica dos pontos'],
  ]);
  assert.equal(result.payments[0].valor_alocado, 12.5);
  const credit = await f.pdv.customerCreditSummary({ ...scope, clientId, accessToken: 'valid' });
  assert.equal(credit.credit.saldo, 25.5);
  assert.equal(credit.credit.lancamentos[0].descricao, 'Teste');
  const dataQueries = f.queries.filter(q => q.sql.includes('as payments') || q.sql.includes('as credit'));
  assert.deepEqual(dataQueries.map(q => q.params), [[tenantId, actorId, orderId, 'residencial'], [tenantId, actorId, clientId, 'residencial']]);
  for (const q of dataQueries) {
    assert.match(q.sql, /private\.current_tenant_id\(\)/);
    assert.match(q.sql, /private\.has_any_module_access/);
    assert.match(q.sql, /private\.can_access_area/);
  }
  const ordinary = fixture();
  assert.equal((await ordinary.pdv.listPayments({ ...scope, orderId, accessToken: 'valid' })).payments[0].canReverse, false);
});

test('PDV: falha fechada para sessão, tenant, módulo, área, RLS e referência não visível', async () => {
  for (const security of [{ tenant: false }, { module: false }, { area: false }, { actor: false }, { rls: false }]) {
    const f = fixture({ security });
    await assert.rejects(f.pdv.customerCreditSummary({ ...scope, clientId, accessToken: 'valid' }), e => [403, 503].includes(e.status));
    assert.equal(f.queries.some(q => q.sql.includes('as credit')), false);
  }
  const invalidSession = fixture({ tokenValid: false });
  await assert.rejects(invalidSession.pdv.listPayments({ ...scope, orderId, accessToken: 'valid' }), e => e.status === 401);
  assert.equal(invalidSession.queries.length, 0);
  for (const [params, method, arg] of [[{ orderVisible: false }, 'listPayments', { orderId }], [{ clientVisible: false }, 'customerCreditSummary', { clientId }]]) {
    await assert.rejects(fixture(params).pdv[method]({ ...scope, ...arg, accessToken: 'valid' }), e => e.status === 404);
  }
  await assert.rejects(fixture().pdv.listPayments({ ...scope, orderId, accessToken: 'valid', actorId }), e => e.status === 400);
  await assert.rejects(createPdvService({ authService: fixture().authService }).listPayments({ ...scope, orderId, accessToken: 'valid' }), e => e.status === 503);
});

test('PDV: rotas HTTP usam Bearer próprio e recusam requisições sem autenticação', async () => {
  const f = fixture({ admin: true });
  const config = { cookieSecure: false, corsOrigins: new Set(), requestBodyLimitBytes: 4096, requestTimeoutMs: 5000, trustProxy: false };
  const server = createApiServer({ auth: {}, pdv: f.pdv, config, pool: {}, logger });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    async function post(path, input) {
      const res = await fetch(`${url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer valid' }, body: JSON.stringify(input) });
      assert.equal(res.status, 200);
      return (await res.json()).data;
    }
    assert.equal((await post('/v1/pdv/payments/list', { ...scope, orderId })).payments[0].id, paymentId);
    assert.equal((await post('/v1/pdv/customers/credit-summary', { ...scope, clientId })).credit.saldo, 25.5);
    for (const path of ['/v1/pdv/payments/list', '/v1/pdv/customers/credit-summary']) {
      const res = await fetch(`${url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      assert.equal(res.status, 401);
    }
  } finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
});
