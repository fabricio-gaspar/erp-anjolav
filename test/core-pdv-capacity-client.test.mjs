import test from 'node:test';
import assert from 'node:assert/strict';
import { createCorePdvClient } from '../src/lib/corePdvClient.ts';
const scope={tenantId:'00000000-0000-4000-8000-000000000001',area:'residencial'};
const deliveryDate='2026-12-10';
const capacity={area:'residencial',date:deliveryDate,configured:true,limit:7,reserved:5.5,available:1.5};
test('cliente usa bearer e recusa capacidade inconsistente',async t=>{
 let result=capacity; let request;
 t.mock.method(globalThis,'fetch',async (url,options)=>{request={url,options}; return Response.json({data:{success:true,capacity:result}})});
 const client=createCorePdvClient('https://dev.example.test',{getAccessToken:()=> 'token'});
 assert.deepEqual(await client.capacity(scope,deliveryDate),capacity);
 assert.equal(request.url,'https://dev.example.test/v1/pdv/capacity');
 assert.equal(request.options.headers.Authorization,'Bearer token');
 assert.deepEqual(JSON.parse(request.options.body),{...scope,deliveryDate});
 assert.equal(request.options.cache,'no-store'); assert.equal(request.options.credentials,'omit');
 for(const value of [{...capacity,area:'industrial'},{...capacity,date:'2026-12-11'},{...capacity,available:7},{...capacity,limit:null}]) {
  result=value; await assert.rejects(client.capacity(scope,deliveryDate),/Resposta inválida/);
 }
});
