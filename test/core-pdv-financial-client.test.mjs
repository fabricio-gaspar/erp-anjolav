import test from "node:test";
import assert from "node:assert/strict";
import { createCorePdvClient, CorePdvError } from "../src/lib/corePdvClient.ts";

const tenantId = "00000000-0000-4000-8000-000000000001";
const orderId = "00000000-0000-4000-8000-000000000002";
const clientId = "00000000-0000-4000-8000-000000000003";
const payment = { id: orderId, metodo: "PIX", status: "CONFIRMADO", momento: "RETIRADA", valor: 12.5,
  created_at: "2026-01-01T00:00:00Z", canEdit: false, canReverse: false };
const credit = { saldo: 25.5, lancamentos: [{ id: clientId, tipo: "CREDITO", valor: 25.5,
  saldoApos: 25.5, descricao: "Recarga", criadoEm: "2026-01-01T00:00:00Z" }] };

test("consultas financeiras usam API e Bearer próprio nas duas operações", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    return Response.json({ data: url.endsWith("/payments/list") ? { success: true, payments: [payment] } : { success: true, credit } });
  });
  const api = createCorePdvClient("https://dev.example.test", { getAccessToken: () => "token" });
  for (const area of ["residencial", "industrial"]) {
    assert.deepEqual(await api.listPayments({ tenantId, area }, orderId), [payment]);
    assert.deepEqual(await api.customerCreditSummary({ tenantId, area }, clientId), credit);
  }
  assert.deepEqual(calls.map(call => call.body), [
    { tenantId, area: "residencial", orderId }, { tenantId, area: "residencial", clientId },
    { tenantId, area: "industrial", orderId }, { tenantId, area: "industrial", clientId },
  ]);
  for (const call of calls) {
    assert.equal(call.options.headers.Authorization, "Bearer token");
    assert.equal(call.options.credentials, "omit");
    assert.equal(call.options.cache, "no-store");
  }
});

test("falhas de acesso e respostas financeiras incompletas não viram histórico vazio ou saldo zero", async t => {
  let response = Response.json({ error: { message: "Acesso negado" } }, { status: 403 });
  t.mock.method(globalThis, "fetch", async () => response);
  const api = createCorePdvClient("https://dev.example.test", { getAccessToken: () => "token" });
  const scope = { tenantId, area: "industrial" };
  await assert.rejects(api.listPayments(scope, orderId), error => error instanceof CorePdvError && error.status === 403);
  response = Response.json({ data: { success: true, credit: { saldo: 0, lancamentos: [{ id: clientId }] } } });
  await assert.rejects(api.customerCreditSummary(scope, clientId), /Resposta inválida/);
  response = Response.json({ data: { success: true, payments: [{ ...payment, created_at: "inválido" }] } });
  await assert.rejects(api.listPayments(scope, orderId), /Resposta inválida/);
  const signedOut = createCorePdvClient("https://dev.example.test", { getAccessToken: () => null });
  await assert.rejects(signedOut.customerCreditSummary(scope, clientId), error => error instanceof CorePdvError && error.status === 401);
});
