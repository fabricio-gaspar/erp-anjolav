import test from 'node:test';
import assert from 'node:assert/strict';
import { createPdvService } from '../src/pdv-service.mjs';
import { createApiServer } from '../src/http.mjs';

const tenantId = '00000000-0000-4000-8000-000000000001';
const actor = '00000000-0000-4000-8000-000000000002';
const orderId = '00000000-0000-4000-8000-000000000003';
const cashRegisterId = '00000000-0000-4000-8000-000000000004';
const paymentId = '00000000-0000-4000-8000-000000000005';
const input = { accessToken: 'valid', tenantId, area: 'residencial', orderId, cashRegisterId,
  moment: 'RETIRADA', payment: { method: 'PIX', amount: 10, installments: 1 }, idempotencyKey: 'pdv:receipt:12345678' };
const sale = { accessToken: 'valid', tenantId, area: 'industrial', clientId: paymentId, cashRegisterId: null,
  deliveryDate: '2026-12-10', urgent: false, urgencyPercentage: 0, discountAmount: 0,
  items: [{ produto_id: paymentId, quantidade: 1 }], payment: null, idempotencyKey: 'pdv:sale:12345678' };
const shared = { 'public.criar_pedido_atendimento_v2': '16015f7da69bace3ad8ee2625ce4b9ae',
  'public.criar_venda_pdv_com_taxa': '2d01ded68a5cc4e0d38290323ac4c495',
  'public.dar_baixa_rol_pdv': '832104681a90c872b6f1a3e68c334c14',
  'private.pdv_actor_allowed': 'd3a96eeda8c4a8d5e02e1087e1e64a58' };
const hashes = {
  legacy: { ...shared, 'public.registrar_pagamento_pdv': '4db725fe108e77452d80e1c2e18fd802', 'public.registrar_pagamentos_pdv_lote': 'aa9b77fad20000a0486579c70695c1a9' },
  corrected: { ...shared, 'public.registrar_pagamento_pdv': '32a1ae9fb3051c65114deb0af39558d5', 'public.registrar_pagamentos_pdv_lote': 'ef948cc1e37dd252e0ddaee19926da95' },
};
function fixture({ version = 'legacy', enabled = false, security = {}, visible = true, sqlError, badResult = false, status = 'em_andamento', condition = 'a_vista' } = {}) {
  const queries = [];
  const client = { async query(sql, params = []) {
    queries.push({ sql, params });
    if (sql.startsWith('set local') || sql.includes('pg_advisory_xact_lock')) return { rows: [] };
    if (sql.includes('as owner_ok')) return { rows: [{ owner_ok: true, bad: '0' }] };
    if (sql.includes('as dev_database')) return { rows: [{ api: true, dev_database: true, actor: true, tenant: true, module: true, area: true, rls: true, ...security }] };
    if (sql.includes('as safe')) return { rows: [{ safe: true }] };
    if (sql.includes('p.prosecdef, pg_get_userbyid')) {
      const key = Object.keys(hashes[version]).find(k => params[0].startsWith(k + '('));
      const owner = version === 'corrected' && key === 'private.pdv_actor_allowed' ? 'anjolav_context_owner' : 'anjolav_pdv_owner';
      return { rows: [{ prosecdef: true, owner, digest: hashes[version][key], api_execute: true, public_execute: false }] };
    }
    if (sql.includes('select o.id,o.status,o.condicao_pagamento')) return { rows: visible ? [{ id: orderId, status, condicao_pagamento: condition }] : [] };
    if (sql.includes('select id,status from public.caixas')) return { rows: [{ id: cashRegisterId, status: 'ABERTO' }] };
    if (sql.includes('select id from public.clientes')) return { rows: [{ id: paymentId }] };
    if (sql.includes('select fingerprint, result from private.pdv_offline_operations')) return { rows: [] };
    if (sql.includes('insert into private.pdv_offline_operations')) return { rows: [], rowCount: 1 };
    if (sql.includes('select public.criar_pedido_atendimento_v2')) return { rows: [{ result: { order: { id: orderId }, idempotent: false } }] };
    if (sql.includes('select public.registrar_pagamento')) {
      if (sqlError) throw Object.assign(new Error('private details'), { code: sqlError });
      const result = sql.includes('_lote') ? { payments: [{ paymentId }, { paymentId: '00000000-0000-4000-8000-000000000006' }], summary: {} } : { paymentId, legacyField: 'preservado' };
      return { rows: [{ result: badResult ? {} : result }] };
    }
    if (sql.includes('select public.dar_baixa')) return { rows: [{ result: { id: orderId, status: 'entregue', legacyField: 'preservado' } }] };
    throw Error(`Unexpected query: ${sql}`);
  } };
  const authService = { authenticate: async (token, fn) => { if (token !== 'valid') throw Object.assign(Error('invalid'), { status: 401 }); return fn({ account: { id: actor }, client }); } };
  return { pdv: createPdvService({ authService, offlineEnabled: true, domesticReceiptEnabled: enabled }), queries };
}

test('industrial e offline conservam guardas originais mesmo com opt-in ligado', async () => {
  for (const enabled of [false, true]) {
    const f = fixture({ enabled });
    assert.equal((await f.pdv.create(sale)).order.id, orderId);
    assert.deepEqual(await f.pdv.offlineReady({ accessToken: 'valid', tenantId, area: 'industrial', expectedActorId: actor }), { ready: true });
    assert.equal((await f.pdv.offlineCreate({ ...sale, expectedActorId: actor })).order.id, orderId);
    assert.equal(f.queries.filter(q => q.sql.includes('select public.criar_pedido_atendimento_v2')).length, 2);
  }
});

test('recebimento e baixa legados preservam retorno, owner e tratamento de faturados', async () => {
  for (const area of ['residencial', 'industrial']) for (const enabled of [false, true]) {
    const f = fixture({ enabled });
    assert.equal((await f.pdv.receive({ ...input, area })).legacyField, 'preservado');
    assert.equal((await f.pdv.close({ accessToken: 'valid', tenantId, area, orderId })).legacyField, 'preservado');
    const invoiced = fixture({ enabled, condition: 'faturado' });
    await assert.rejects(invoiced.pdv.receive({ ...input, area }), e => e.status === 403);
    assert.equal((await invoiced.pdv.close({ accessToken: 'valid', tenantId, area, orderId })).status, 'entregue');
  }
});

test('rota doméstica é opt-in, exclusivamente residencial e rejeita funções antigas', async () => {
  const disabled = fixture();
  await assert.rejects(disabled.pdv.receiveDomestic(input), e => e.status === 503);
  assert.equal(disabled.queries.length, 0);
  const legacy = fixture({ enabled: true });
  await assert.rejects(legacy.pdv.receiveDomestic(input), e => e.status === 503);
  assert.equal(legacy.queries.some(q => q.sql.includes('select public.registrar_pagamento')), false);
  const corrected = fixture({ enabled: true, version: 'corrected' });
  await assert.rejects(corrected.pdv.receiveDomestic({ ...input, area: 'industrial' }), e => e.status === 403);
  assert.equal(corrected.queries.length, 0);
  assert.equal((await corrected.pdv.receiveDomestic(input)).paymentId, paymentId);
  assert.equal(corrected.queries.find(q => q.sql.includes('select public.registrar_pagamento')).params[11], actor);
});

test('rota doméstica permite replay de ROL entregue e rejeita erro ou escopo inadequado', async () => {
  const f = fixture({ enabled: true, version: 'corrected', status: 'entregue' });
  assert.equal((await f.pdv.receiveDomestic(input)).paymentId, paymentId);
  assert.equal(f.queries.some(q => q.sql.includes('select id,status from public.caixas')), false);
  const batch = fixture({ enabled: true, version: 'corrected' });
  await batch.pdv.receiveDomestic({ ...input, payment: [input.payment, { method: 'PIX', amount: 5, installments: 1 }] });
  assert.match(batch.queries.find(q => q.sql.includes('select public.registrar_pagamento')).sql, /_lote/);
  for (const options of [{ security: { tenant: false } }, { security: { area: false } }, { security: { module: false } }, { security: { rls: false } }, { visible: false }]) {
    const denied = fixture({ enabled: true, version: 'corrected', ...options });
    await assert.rejects(denied.pdv.receiveDomestic(input));
    assert.equal(denied.queries.some(q => q.sql.includes('select public.registrar_pagamento')), false);
  }
  for (const [sqlError, status] of [['P4A01', 409], ['P4A02', 409], ['42501', 403]]) {
    await assert.rejects(fixture({ enabled: true, version: 'corrected', sqlError }).pdv.receiveDomestic(input), e => e.status === status && !e.message.includes('private details'));
  }
  await assert.rejects(fixture({ enabled: true, version: 'corrected', badResult: true }).pdv.receiveDomestic(input), e => e.status === 503);
});

test('HTTP mantém rota existente e isola nova rota autenticada e desativada por padrão', async () => {
  const f = fixture();
  const config = { cookieSecure: false, corsOrigins: new Set(), requestBodyLimitBytes: 4096, requestTimeoutMs: 5000, trustProxy: false };
  const server = createApiServer({ auth: {}, pdv: f.pdv, config, pool: {}, logger: { info() {}, error() {} } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    const { accessToken, ...body } = input;
    const post = (route, auth = true) => fetch(url + route, { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${accessToken}` } : {}) }, body: JSON.stringify(body) });
    assert.equal((await post('/v1/pdv/orders/receive')).status, 200);
    assert.equal((await post('/v1/pdv/domestic/orders/receive')).status, 503);
    assert.equal((await post('/v1/pdv/domestic/orders/receive', false)).status, 401);
  } finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
});


test('HTTP experimental usa handler próprio quando habilitado', async () => {
  const f = fixture({ enabled: true, version: 'corrected' });
  const config = { cookieSecure: false, corsOrigins: new Set(), requestBodyLimitBytes: 4096, requestTimeoutMs: 5000, trustProxy: false };
  const server = createApiServer({ auth: {}, pdv: f.pdv, config, pool: {}, logger: { info() {}, error() {} } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const { accessToken, ...body } = input;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/pdv/domestic/orders/receive`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` }, body: JSON.stringify(body) });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.paymentId, paymentId);
  } finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
});
