import test from "node:test";
import assert from "node:assert/strict";
import { createCatalogService } from "../src/catalog-service.mjs";
const tenantId = "a0000000-0000-4000-8000-000000000001";
const actor = "b0000000-0000-4000-8000-000000000002";
const base = { accessToken:"session",tenantId,area:"residencial",page:1,pageSize:25,term:"x",status:"all" };
const state = { api_role:true,product_rls:true,actor:true,tenant:true,module:true,area:true };
function setup(security = state) {
  const queries = [];
  const client = { async query(sql,values) { queries.push({sql,values}); return {rows:queries.length===1 ? [security] : [{ id:actor, nome:"x", __total:"1" }]}; } };
  return { queries, service:createCatalogService({authService:{authenticate:async (token, callback, options) => { assert.equal(token,"session"); assert.equal(options.readOnly,true); return callback({account:{id:actor},client}); }}}) };
}
test("catálogo consulta com escopo e parâmetros vinculados", async () => {
  const {service,queries}=setup(); const result=await service.listProducts(base);
  assert.equal(result.total,1); assert.equal(result.items[0].nome,"x");
  assert.match(queries[1].sql,/p\.tenant_id = private\.current_tenant_id\(\)/);
  assert.match(queries[1].sql,/private\.can_access_area/);
  assert.deepEqual(queries[1].values.slice(0,4),[tenantId,actor,["produtos"],"residencial"]);
});
test("nega identidade, empresa, módulo ou área antes de ler produtos", async () => {
  for (const field of ["actor","tenant","module","area"]) {
    const {service,queries}=setup({...state,[field]:false});
    await assert.rejects(service.listProducts(base),e=>e.status===403);
    assert.equal(queries.length,1);
  }
});
test("RLS ou papel impróprio bloqueiam consulta", async () => {
  for (const field of ["api_role","product_rls"]) {
    const {service,queries}=setup({...state,[field]:false});
    await assert.rejects(service.listProducts(base),e=>e.status===503);
    assert.equal(queries.length,1);
  }
});
