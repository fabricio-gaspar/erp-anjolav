import test from 'node:test';
import assert from 'node:assert/strict';
import { createPdvService } from '../src/pdv-service.mjs';
import { loadConfig } from '../src/config.mjs';

const tenantId='00000000-0000-4000-8000-000000000001';
const actor='00000000-0000-4000-8000-000000000002';
const input={accessToken:'token',tenantId,area:'residencial',deliveryDate:'2026-12-10'};
const snapshot={area:'residencial',date:'2026-12-10',configured:true,limit:7,reserved:5.5,available:1.5};
function fixture({ security={}, safe=true, result=snapshot, enabled=true }={}) {
 const calls=[];
 const authService={authenticate:async (token,fn,options)=>{
  assert.equal(token,'token'); assert.deepEqual(options,{readOnly:true});
  return fn({account:{id:actor},client:{query:async (sql,params)=>{
   calls.push({sql,params});
   if(sql.startsWith('set local'))return {rows:[]};
   if(sql.includes('as owner_ok'))return {rows:[{owner_ok:true,bad:'0'}]};
   if(sql.includes('as dev_database'))return {rows:[{api:true,dev_database:true,actor:true,tenant:true,module:true,area:true,rls:true,...security}]};
   if(sql.includes('anjolav_capacity_reader'))return {rows:[{safe}]};
   if(sql.includes('as capacity'))return {rows:[{capacity:result}]};
   throw Error('SQL inesperado');
  }}});
 }};
 return {calls,service:createPdvService({authService,capacityReadEnabled:enabled})};
}
test('consulta parametrizada somente depois dos guards',async()=>{
 const {service,calls}=fixture();
 assert.deepEqual(await service.capacity(input),{success:true,capacity:snapshot});
 assert.deepEqual(calls.at(-1).params,[tenantId,'residencial','2026-12-10']);
 assert.match(calls.at(-2).sql,/rolbypassrls/);
 assert.match(calls.at(-2).sql,/pg_get_functiondef/);
});
test('flag, identidade, tenant, módulo, área, RLS e contrato falham fechados',async()=>{
 await assert.rejects(fixture({enabled:false}).service.capacity(input),e=>e.status===503);
 for(const [field,status] of [['tenant',403],['actor',403],['module',403],['area',403],['rls',503],['api',503],['dev_database',503]]) {
  const f=fixture({security:{[field]:false}}); await assert.rejects(f.service.capacity(input),e=>e.status===status);
  assert.equal(f.calls.some(x=>x.sql.includes('as capacity')),false);
 }
 const f=fixture({safe:false}); await assert.rejects(f.service.capacity(input),e=>e.status===503);
 assert.equal(f.calls.some(x=>x.sql.includes('as capacity')),false);
 for(const result of [{...snapshot,date:'2026-12-11'},{...snapshot,available:0},{...snapshot,reserved:-1},{...snapshot,limit:null}])
  await assert.rejects(fixture({result}).service.capacity(input),e=>e.status===503);
 for(const patch of [{deliveryDate:'2026-02-30'},{area:'outro'},{tenantId:'x'},{actorId:actor}])
  await assert.rejects(fixture().service.capacity({...input,...patch}),e=>e.status===400);
});
test('capacidade é opt-in independente e apenas em development',()=>{
 const env={ANJOLAV_APP_ENV:'test', APP_ORIGIN:'https://dev.example.test', DATABASE_URL:'postgresql://user:password@database:5432/dev', AUTH_TOKEN_PEPPER:'a'.repeat(48), JWT_ACCESS_SECRET:'j'.repeat(48), REFRESH_TOKEN_PEPPER:'r'.repeat(48), MFA_ENCRYPTION_KEY:Buffer.alloc(32,7).toString('base64')};
 assert.equal(loadConfig(env).pdvCapacityReadEnabled,false);
 assert.throws(()=>loadConfig({...env,ANJOLAV_PDV_CAPACITY_READ_ENABLED:'true'}));
 assert.throws(()=>loadConfig({...env,ANJOLAV_APP_ENV:'production',ANJOLAV_PDV_ENABLED:'true',ANJOLAV_PDV_CAPACITY_READ_ENABLED:'true'}));
 assert.equal(loadConfig({...env,ANJOLAV_APP_ENV:'development',ANJOLAV_PDV_ENABLED:'true',ANJOLAV_PDV_CAPACITY_READ_ENABLED:'true'}).pdvCapacityReadEnabled,true);
});
test('rota exige bearer e passa apenas o escopo solicitado',async()=>{
 const {createApiServer}=await import('../src/http.mjs');
 const f=fixture(); const config={cookieSecure:false,corsOrigins:new Set(),requestBodyLimitBytes:4096,requestTimeoutMs:5000,trustProxy:false};
 const server=createApiServer({auth:{},pdv:f.service,config,pool:{},logger:{info(){},error(){}}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try {
  const url=`http://127.0.0.1:${server.address().port}/v1/pdv/capacity`;
  const payload={tenantId,area:input.area,deliveryDate:input.deliveryDate};
  const post=(body,token)=>fetch(url,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body)});
  assert.equal((await post(payload)).status,401);
  assert.equal((await post(input,'token')).status,400);
  const response=await post(payload,'token'); assert.equal(response.status,200);
  assert.deepEqual((await response.json()).data.capacity,snapshot);
  assert.equal(response.headers.get('cache-control'),'no-store');
 } finally { await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve())); }
});
