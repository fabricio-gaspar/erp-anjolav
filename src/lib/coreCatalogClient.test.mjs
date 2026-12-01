import test from "node:test";
import assert from "node:assert/strict";
import { createCoreCatalogClient } from "./coreCatalogClient.ts";
const tenantId = "a0000000-0000-4000-8000-000000000001";
const id = "b0000000-0000-4000-8000-000000000002";
const scope = { tenantId,area:"residencial",term:"edredom",page:1,pageSize:25,status:"all",category:"all",businessUnit:"all",letter:"TODOS" };
const row = { id,nome:"Edredom",codigo:"0001",descricao:null,preco:"12.50",tabelas_preco:["padrao"],unidade:"peca",unidade_negocio:"ID2",categoria:null,porte:null,status:"ativo",peso_medio_kg:"1.20",tempo_processo_min:null,processo_lavagem:null,temperatura_maxima:null,requer_secadora:false,cor:null,composicao:null,instrucoes_especiais:null,created_at:"2026-01-01",updated_at:"2026-01-01" };
test("cliente envia sessão e escopo e converte valores numéricos", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url,"http://localhost:4000/v1/catalog/products/search");
    assert.equal(options.headers.Authorization,"Bearer token"); assert.deepEqual(JSON.parse(options.body),scope);
    return Response.json({data:{items:[row],total:1,page:1,pageSize:25,hasMore:false}});
  };
  try { const data=await createCoreCatalogClient("http://localhost:4000",{getAccessToken:()=>"token"}).search(scope); assert.equal(data.items[0].preco,12.5); assert.equal(data.items[0].peso_medio_kg,1.2); }
  finally { globalThis.fetch=previous; }
});
test("cliente rejeita resposta incorreta e não mascara erro de autorização", async () => {
  const previous = globalThis.fetch;
  const client=createCoreCatalogClient("http://localhost:4000",{getAccessToken:()=>"token"});
  try {
    globalThis.fetch=async()=>Response.json({data:{items:[{...row,preco:"nan"}],total:1,page:1,pageSize:25,hasMore:false}});
    await assert.rejects(client.search(scope),/Resposta inválida/);
    globalThis.fetch=async()=>Response.json({error:{}},{status:403});
    await assert.rejects(client.search(scope),e=>e.status===403);
  } finally { globalThis.fetch=previous; }
});
