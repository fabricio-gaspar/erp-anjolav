import test from "node:test";
import assert from "node:assert/strict";
import { createCatalogWriteService } from "../src/catalog-write-service.mjs";

const id = "a0000000-0000-4000-8000-000000000001";
const good = { nome:"Edredom", codigo:null, descricao:null, preco:12.5, tabelas_preco:["padrao"], unidade:"peca", unidade_negocio:"ID2", categoria:null, porte:null, status:"ativo", peso_medio_kg:null, tempo_processo_min:null, processo_lavagem:null, temperatura_maxima:null, requer_secadora:false, cor:null, composicao:null, instrucoes_especiais:null };
const input = { accessToken:"session", tenantId:id, area:"residencial", product:good };
let calls = 0;
const service = createCatalogWriteService({ authService: { authenticate() { calls++; throw new Error("must not connect"); } } });
test("escrita permanece fechada mesmo com entrada válida até auditoria", async () => {
  calls = 0;
  await assert.rejects(service.save(input), e => e.status === 503 && e.code === "catalog_write_security_unavailable");
  await assert.rejects(service.status({ accessToken:"session",tenantId:id,area:"residencial",productId:id,status:"inativo" }), e => e.status === 503);
  assert.equal(calls, 0);
});
test("dados adicionais, outra operação e valores inválidos são rejeitados", async () => {
  for (const product of [{...good,tenant_id:id}, {...good,unidade_negocio:"ID1"}, {...good,preco:-1}, {...good,tabelas_preco:["padrao","padrao"]}])
    await assert.rejects(service.save({...input,product}), e => e.status === 400);
  await assert.rejects(service.status({...input, productId:id,status:"inativo"}), e => e.status === 400);
});

test("flag de escrita é opt-in e não permite produção", async () => {
  const { loadConfig } = await import("../src/config.mjs");
  const env = { ANJOLAV_APP_ENV:"development",APP_ORIGIN:"https://dev.example.test",DATABASE_URL:"postgresql://user:password@database:5432/local",JWT_ACCESS_SECRET:"j".repeat(48),AUTH_TOKEN_PEPPER:"a".repeat(48),REFRESH_TOKEN_PEPPER:"r".repeat(48),MFA_ENCRYPTION_KEY:Buffer.alloc(32).toString("base64") };
  assert.equal(loadConfig(env).catalogWriteEnabled,false);
  assert.equal(loadConfig({...env,ANJOLAV_CATALOG_WRITE_ENABLED:"true"}).catalogWriteEnabled,true);
  assert.throws(() => loadConfig({...env,ANJOLAV_APP_ENV:"production",ANJOLAV_CATALOG_WRITE_ENABLED:"true"}),/exclusiva de development/);
});

test("rotas de escrita exigem bearer e recusam campos extras", async () => {
  const { Readable } = await import("node:stream");
  const { createApiServer } = await import("../src/http.mjs");
  const config = { corsOrigins:new Set(),requestBodyLimitBytes:8192,requestTimeoutMs:5000,trustProxy:false };
  const server = createApiServer({auth:{},catalogWrites:service,config,logger:{info(){},error(){}}});
  async function post(data, authorization) {
    const req=Readable.from([Buffer.from(JSON.stringify(data))]); req.setTimeout=()=>{};
    Object.assign(req,{url:"/v1/catalog/products/status",method:"POST",socket:{remoteAddress:"127.0.0.1"},headers:{"content-type":"application/json",...(authorization ? {authorization} : {})}});
    return new Promise(resolve=>{ const response={setHeader(){},writeHead(status){this.statusCode=status;},end(body){this.writableEnded=true;resolve({status:this.statusCode,body:JSON.parse(body)});}}; server.emit("request",req,response); });
  }
  const data={tenantId:id,area:"residencial",productId:id,status:"inativo"};
  assert.equal((await post(data)).status,401);
  assert.equal((await post({...data,accessToken:"forjado"},"Bearer real")).status,400);
  assert.equal((await post(data,"Bearer real")).status,503);
});
