import test from "node:test";
import assert from "node:assert/strict";
import { createCoreCustomerWriteClient } from "../src/lib/coreCustomerWriteClient.ts";

const tenantId = "00000000-0000-4000-8000-000000000001";
const customerId = "00000000-0000-4000-8000-000000000002";
const addressId = "00000000-0000-4000-8000-000000000003";
const scope = { tenantId, area: "industrial" };
const customer = { id: customerId, tipo_pessoa: "cpf", classificacao: "industrial", razao_social: "Pessoa Teste", cpf_cnpj: null, nome_fantasia: null, email: null, telefone: null, telefone2: null, contato: null, inscricao_estadual: null, inscricao_municipal: null, regime_tributario: null, observacoes: null, tabela_preco_tipo: "padrao", ativo: true, created_at: "2026-01-01", updated_at: "2026-01-01" };
const address = { id: addressId, cliente_id: customerId, tipo: "principal", nome: null, cep: null, logradouro: "Rua A", numero: null, complemento: null, bairro: null, cidade: "Cidade", uf: "SP", pais: "Brasil", instrucoes: null, principal: true, ativo: true, latitude: "-23.5", longitude: "-46.5", created_at: "2026-01-01", updated_at: "2026-01-01" };
const draft = { clientId: null, legalName: "Pessoa Teste" };
const addressDraft = { clientId: customerId };

test("cadastro, edição, revisão e endereços usam a API DEV com escopo e bearer", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    const payload = url.endsWith("/edit/review") ? { items: [] } : url.endsWith("/edit/addresses") ? { items: [address] } : url.endsWith("/address/save") ? { address } : { customer };
    return Response.json({ data: payload });
  });
  const api = createCoreCustomerWriteClient("https://dev.anjolav.wfdigital.com.br", { getAccessToken: () => "token" });
  assert.deepEqual(await api.review(scope, draft), []);
  assert.equal((await api.save(scope, draft)).id, customerId);
  assert.equal((await api.save(scope, { ...draft, clientId: customerId })).id, customerId);
  assert.equal((await api.get(scope, customerId)).id, customerId);
  assert.equal((await api.addresses(scope, customerId))[0].latitude, -23.5);
  assert.equal((await api.saveAddress(scope, customerId, addressDraft)).id, addressId);
  assert.deepEqual(calls.map(c => new URL(c.url).pathname), ["/v1/customers/edit/review", "/v1/customers/save", "/v1/customers/save", "/v1/customers/edit/get", "/v1/customers/edit/addresses", "/v1/customers/address/save"]);
  for (const { options, body } of calls) {
    assert.equal(body.tenantId, tenantId); assert.equal(body.area, "industrial");
    assert.equal(options.headers.Authorization, "Bearer token"); assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error"); assert.equal(options.cache, "no-store");
  }
});

test("origem, sessão, erro de autorização e respostas de outro cliente falham fechados", async t => {
  for (const url of ["https://example.com", "http://dev.anjolav.wfdigital.com.br", "https://dev.anjolav.wfdigital.com.br/path", "https://u:p@dev.anjolav.wfdigital.com.br"]) assert.throws(() => createCoreCustomerWriteClient(url, { getAccessToken: () => "x" }));
  const api = createCoreCustomerWriteClient("https://dev.anjolav.wfdigital.com.br", { getAccessToken: () => "token" });
  let response = Response.json({ error: {} }, { status: 403 });
  t.mock.method(globalThis, "fetch", async () => response);
  await assert.rejects(api.get(scope, customerId), e => e.status === 403);
  response = Response.json({ data: { customer: { ...customer, id: addressId } } });
  await assert.rejects(api.get(scope, customerId), /Resposta inválida/);
  response = Response.json({ data: { items: [{ ...address, cliente_id: addressId }] } });
  await assert.rejects(api.addresses(scope, customerId), /Resposta inválida/);
  await assert.rejects(api.get({ ...scope, tenantId: "inválido" }, customerId), /Escopo inválido/);
  await assert.rejects(createCoreCustomerWriteClient("http://127.0.0.1:18080", { getAccessToken: () => null }).get(scope, customerId), /Sessão indisponível/);
});
