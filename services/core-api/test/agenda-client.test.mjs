import assert from 'node:assert/strict';
import test from 'node:test';
import { createCoreAgendaClient } from '../../../src/lib/coreAgendaClient.ts';
const tenantId = '11111111-1111-4111-8111-111111111111';
const clientId = '22222222-2222-4222-8222-222222222222';
const itemId = '33333333-3333-4333-8333-333333333333';
const input = { tenantId, area: 'residencial', start: '2026-01-01', end: '2026-01-30', pendingOnly: false, type: null, page: 1 };
const row = { id: itemId, cliente_id: clientId, tipo: 'entrega', data: '2026-01-01', horario: null, frequencia: null, recorrente: false, motorista_id: null, observacoes: null, status: 'agendado', created_at: '2026-01-01', updated_at: '2026-01-01', razao_social: 'Cliente fictício', motorista_nome: null, gerado_por_configuracao_cliente: false };
test('cliente usa token próprio e converte o resultado da agenda', async t => {
  let request;
  t.mock.method(globalThis, 'fetch', async (url, options) => { request = { url, options }; return Response.json({ data: { items: [row], page: 1, hasMore: false } }); });
  const client = createCoreAgendaClient('https://dev.example.test', { getAccessToken: () => 'token' });
  const result = await client.appointments(input);
  assert.equal(request.url, 'https://dev.example.test/v1/agenda/appointments/list');
  assert.equal(request.options.headers.Authorization, 'Bearer token');
  assert.equal(request.options.credentials, 'omit');
  assert.deepEqual(JSON.parse(request.options.body), input);
  assert.equal(result.items[0].cliente.razao_social, 'Cliente fictício');
  assert.equal(result.hasMore, false);
});
test('cliente rejeita resposta malformada e sessão ausente', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ data: { items: [{ ...row, id: 'invalido' }], page: 1, hasMore: false } }));
  await assert.rejects(createCoreAgendaClient('https://dev.example.test', { getAccessToken: () => 'token' }).appointments(input), /Resposta inválida/);
  await assert.rejects(createCoreAgendaClient('https://dev.example.test', { getAccessToken: () => null }).appointments(input), error => error.status === 401);
});
test('alteração usa apenas bearer, não repete automaticamente e reconhece conflito', async t => {
  let requests = 0;
  const change = { tenantId, area: 'residencial', id: itemId, revision: '2026-01-01 10:00:00+00', action: 'cancel', data: { reason: '' } };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests++;
    assert.equal(url, 'https://dev.example.test/v1/agenda/appointments/change');
    assert.equal(options.headers.Authorization, 'Bearer token');
    assert.equal(options.credentials, 'omit');
    assert.deepEqual(JSON.parse(options.body), change);
    return Response.json({}, { status: 409 });
  });
  const client = createCoreAgendaClient('https://dev.example.test', { getAccessToken: () => 'token' });
  await assert.rejects(client.change(change), error => error.status === 409 && /alterado/.test(error.message));
  assert.equal(requests, 1);
});
