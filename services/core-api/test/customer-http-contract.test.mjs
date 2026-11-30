import assert from "node:assert/strict";
import test from "node:test";
import { createApiServer } from "../src/http.mjs";
import { createCoreCustomerClient } from "../../../src/lib/coreCustomerClient.ts";

test("cliente e rota de pesquisa usam o mesmo contrato e exigem autenticação", async () => {
  const tenantId = "00000000-0000-4000-8000-000000000001";
  const customer = { id: "00000000-0000-4000-8000-000000000002", razao_social: "Cliente fictício", nome_fantasia: null, cpf_cnpj: null, telefone: null, email: null };
  const calls = [];
  const customers = { async search(input) { calls.push(input); return { items: [customer] }; } };
  const config = { cookieSecure: false, corsOrigins: new Set(), requestBodyLimitBytes: 4096, requestTimeoutMs: 5000, trustProxy: false };
  const server = createApiServer({ auth: {}, customers, config, pool: {}, logger: { info() {}, error() {} } });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const client = createCoreCustomerClient({ baseUrl, authClient: { getAccessToken: () => "test-token" } });
    assert.deepEqual(await client.search({ tenantId, area: "residencial", term: "Cliente" }), { items: [customer] });
    assert.deepEqual(calls, [{ tenantId, area: "residencial", term: "Cliente", accessToken: "test-token" }]);
    const denied = await fetch(`${baseUrl}/v1/customers/search`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tenantId, area: "residencial", term: "Cliente" }) });
    assert.equal(denied.status, 401);
    const invalid = await fetch(`${baseUrl}/v1/customers/search`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" }, body: JSON.stringify({ tenantId, area: "residencial", term: "Cliente", isAdmin: true }) });
    assert.equal(invalid.status, 400);
    assert.equal(calls.length, 1);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
