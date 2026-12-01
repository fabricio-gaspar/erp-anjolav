import test from 'node:test';
import assert from 'node:assert/strict';
import { createCorePdvClient, CorePdvError } from '../src/lib/corePdvClient.ts';
import { loadReceipt, saveReceipt } from '../src/lib/corePdvPendingReceipt.ts';

const actorId = '00000000-0000-4000-8000-000000000001';
const tenantId = '00000000-0000-4000-8000-000000000002';
const orderId = '00000000-0000-4000-8000-000000000003';
const cashRegisterId = '00000000-0000-4000-8000-000000000004';
const pending = { actorId, tenantId, area: 'residencial', request: { orderId, cashRegisterId, moment: 'RETIRADA',
  payment: { method: 'PIX', amount: 10, installments: 1 }, idempotencyKey: 'pdv:receipt:00000000-0000-4000-8000-000000000005' } };

test('recuperação mantém chave e dados após falha de rede e restringe o escopo', async t => {
  const data = new Map();
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    setItem: (key, value) => data.set(key, value), getItem: key => data.get(key) ?? null, removeItem: key => data.delete(key),
  } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
  t.after(() => {
    if (oldStorage) Object.defineProperty(globalThis, 'sessionStorage', oldStorage); else delete globalThis.sessionStorage;
    if (oldNavigator) Object.defineProperty(globalThis, 'navigator', oldNavigator); else delete globalThis.navigator;
  });
  assert.equal(saveReceipt(pending), true);
  assert.equal(loadReceipt('different', tenantId, 'residencial'), null);
  assert.equal(loadReceipt(actorId, orderId, 'residencial'), null);
  assert.equal(loadReceipt(actorId, tenantId, 'industrial'), null);
  const recovered = loadReceipt(actorId, tenantId, 'residencial');
  assert.deepEqual(recovered, pending);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body), headers: options.headers });
    if (calls.length === 1) throw new Error('connection lost');
    return Response.json({ data: { paymentId: orderId } });
  });
  const client = createCorePdvClient('https://dev.example.test', { getAccessToken: () => 'token' });
  const scope = { tenantId, area: 'residencial' };
  await assert.rejects(client.receiveDomestic(scope, pending.request), e => e instanceof CorePdvError && e.uncertain);
  assert.equal((await client.receiveDomestic(scope, recovered.request)).paymentId, orderId);
  assert.deepEqual(calls[0].body, calls[1].body);
  assert.ok(calls.every(call => call.url.endsWith('/v1/pdv/domestic/orders/receive')));
  assert.equal(calls[0].headers.Authorization, 'Bearer token');
  assert.equal(saveReceipt(null), true);
  assert.equal(loadReceipt(actorId, tenantId, 'residencial'), null);
});


test('cliente legado usa rota anterior, sem fallback automático para experimental', async t => {
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
  t.after(() => { if (oldNavigator) Object.defineProperty(globalThis, 'navigator', oldNavigator); else delete globalThis.navigator; });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => { calls.push(url); return Response.json({ error: { message: 'indisponível' } }, { status: 503 }); });
  const client = createCorePdvClient('https://dev.example.test', { getAccessToken: () => 'token' });
  await assert.rejects(client.receive({ tenantId, area: 'industrial' }, pending.request));
  assert.deepEqual(calls, ['https://dev.example.test/v1/pdv/orders/receive']);
});
