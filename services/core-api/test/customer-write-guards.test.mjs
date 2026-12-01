import test from "node:test";
import assert from "node:assert/strict";
import { createCustomerWriteService } from "../src/customer-write-service.mjs";

const tenantId = "00000000-0000-4000-8000-000000000001";
const accountId = "00000000-0000-4000-8000-000000000002";
const customerId = "00000000-0000-4000-8000-000000000003";
const scope = { accessToken: "token", tenantId, area: "residencial", customerId };
function fixture({ security = {}, access = {}, signature = true, context = true } = {}) {
  let touched = false;
  const client = { async query(sql) {
    if (sql.startsWith("set local")) return { rows: [] };
    if (sql.includes("current_database()")) return { rows: [{ clone: true, api: true, restricted: true, rls: true, installed: true, ...security }] };
    if (sql.includes("anjolav_context_owner")) return { rows: [{ owner_ok: context, bad: "0" }] };
    if (sql.includes("select private.customer_write_ready_dev()")) return { rows: [{ ok: signature }] };
    if (sql.includes("auth.uid()=$1")) return { rows: [{ actor: true, tenant: true, module: true, area: true, ...access }] };
    touched = true; return { rows: [{ id: customerId }] };
  } };
  return { service: createCustomerWriteService({ authService: { authenticate: async (_token, action) => action({ account: { id: accountId }, client }) } }), touched: () => touched };
}

test("escrita de clientes exige clone, RLS, assinatura, contexto e acesso de ator, tenant, módulo e área", async () => {
  for (const config of [ ...["clone", "api", "restricted", "rls", "installed"].map(key => ({ security: { [key]: false } })), { signature: false }, { context: false }, ...["actor", "tenant", "module", "area"].map(key => ({ access: { [key]: false } })) ]) {
    const f = fixture(config);
    await assert.rejects(f.service.getCustomer(scope), e => [403, 503].includes(e.status));
    assert.equal(f.touched(), false);
  }
  const f = fixture();
  assert.equal((await f.service.getCustomer(scope)).customer.id, customerId);
  assert.equal(f.touched(), true);
});

test("dados extras e área inválida são recusados antes de acessar o banco", async () => {
  const f = fixture();
  await assert.rejects(f.service.getCustomer({ ...scope, area: "central" }), e => e.status === 400);
  await assert.rejects(f.service.getCustomer({ ...scope, isAdmin: true }), e => e.status === 400);
  assert.equal(f.touched(), false);
});
