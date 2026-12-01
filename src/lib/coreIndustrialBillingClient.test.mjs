import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreIndustrialBillingClient } from './coreIndustrialBillingClient.ts';

const tenantId = '11111111-1111-4111-8111-111111111111';
const clientId = '22222222-2222-4222-8222-222222222222';
const input = { tenantId, start: '2026-01-01', end: '2026-01-31', page: 1, size: 25 };
const client = { cliente_id: clientId, razao_social: 'Empresa fictícia', cpf_cnpj: null, movimentos: 1, faturaveis: 1, nao_faturaveis: 0, valor_faturavel: '123.45' };
test('consulta usando apenas token próprio e preserva valores decimais e filtros', async () => {
  const calls = [];
  const api = createCoreIndustrialBillingClient('http://localhost:3000', { getAccessToken: () => 'token' }, async (url, options) => {
    calls.push({ url, options });
    return Response.json({ data: { items: [client], total: 1 } });
  });
  assert.deepEqual(await api.clients(input), { items: [client], total: 1 });
  assert.equal(calls[0].url, 'http://localhost:3000/v1/industrial-billing/clients');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer token');
  assert.equal(calls[0].options.credentials, 'omit');
  assert.deepEqual(JSON.parse(calls[0].options.body), input);
});
test('envia cliente, página e período na consulta de ROLs e aceita total desconhecido', async () => {
  const roll = { ordem_id: clientId, numero: '10', data_retirada: '2026-01-02', status: 'entregue', condicao_pagamento: 'faturado', valor_total: '12.00', valor_pago: '0.00', motivo_bloqueio: null };
  const api = createCoreIndustrialBillingClient('http://localhost:3000', { getAccessToken: () => 'token' }, async (url, options) => {
    assert.match(url, /\/rolls$/); assert.deepEqual(JSON.parse(options.body), { ...input, page: 2, clientId });
    return Response.json({ data: { items: [roll], total: null } });
  });
  assert.equal((await api.rolls({ ...input, page: 2, clientId })).total, null);
});
test('recusa resposta malformada, propaga negação e não envia sem sessão', async () => {
  let calls = 0;
  const missing = createCoreIndustrialBillingClient('http://localhost:3000', { getAccessToken: () => null }, async () => { calls++; throw new Error(); });
  await assert.rejects(missing.clients(input), e => e.status === 401); assert.equal(calls, 0);
  const denied = createCoreIndustrialBillingClient('http://localhost:3000', { getAccessToken: () => 't' }, async () => Response.json({ error: { message: 'Acesso negado' } }, { status: 403 }));
  await assert.rejects(denied.invoices(input), e => e.status === 403 && e.message === 'Acesso negado');
  const malformed = createCoreIndustrialBillingClient('http://localhost:3000', { getAccessToken: () => 't' }, async () => Response.json({ data: { items: [{ ...client, valor_faturavel: 'NaN' }], total: 1 } }));
  await assert.rejects(malformed.clients(input), /Resposta inválida/);
});
test('faturas utilizam o endpoint próprio e mantêm valores precisos', async () => {
  const invoice = { id: clientId, razao_social: 'Empresa fictícia', periodo_inicio: '2026-01-01', periodo_fim: '2026-01-31', valor_total: '1234567890.10', valor_pago: '1.20', status: 'aberta', status_pagamento: 'parcial', data_vencimento: null };
  const api = createCoreIndustrialBillingClient('http://localhost:3000', { getAccessToken: () => 't' }, async url => {
    assert.match(url, /\/invoices$/); return Response.json({ data: { items: [invoice], total: 1 } });
  });
  assert.equal((await api.invoices(input)).items[0].valor_total, '1234567890.10');
});

test('bloqueia filtros inválidos sem enviar requisição', async () => {
  let calls = 0;
  const api = createCoreIndustrialBillingClient('http://localhost:3000', { getAccessToken: () => 'token' }, async () => { calls++; throw new Error('não deveria enviar'); });
  for (const invalid of [
    { ...input, start: '2026-02-30' },
    { ...input, start: '0000-01-01' },
    { ...input, start: '2026-02-01', end: '2026-01-01' },
    { ...input, start: '2024-01-01', end: '2025-01-02' },
    { ...input, page: 0 },
    { ...input, size: 101 },
    { ...input, tenantId: 'invalid' },
  ]) await assert.rejects(api.clients(invalid), e => e.status === 400);
  await assert.rejects(api.rolls({ ...input, clientId: 'invalid' }), e => e.status === 400);
  assert.equal(calls, 0);
});
