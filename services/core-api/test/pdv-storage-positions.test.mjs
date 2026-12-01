import test from 'node:test';
import assert from 'node:assert/strict';
import { createPdvService } from '../src/pdv-service.mjs';
import { createApiServer } from '../src/http.mjs';

const tenantId='00000000-0000-4000-8000-000000000001';
const actorId='00000000-0000-4000-8000-000000000002';
const positionId='00000000-0000-4000-8000-000000000003';
const orderId='00000000-0000-4000-8000-000000000004';
const itemId='00000000-0000-4000-8000-000000000005';
const scope={ tenantId,area:'residencial',accessToken:'valid' };
const values={ tipo:'cabideiro',codigo:'001',nome_exibicao:'Cabideiro 001',ordem:1,ativo:true };
function fixture({security={},safe=true,updated=true,orderStatus='em_producao',visibleItem=true,invoker=true,rows}={}) {
  const calls=[];
  const client={async query(sql,params) {
    calls.push({sql,params});
    if(sql.startsWith('set local')) return {rows:[]};
    if(sql.includes('as owner_ok')) return {rows:[{owner_ok:true,bad:'0'}]};
    if(sql.includes('as dev_database')) return {rows:[{api:true,dev_database:true,rls:true,actor:true,tenant:true,module:true,area:true,...security}]};
    if(sql.includes('as safe')) return {rows:[{safe}]};
    if(sql.includes('select o.id,o.status,o.condicao_pagamento')) return {rows:[{id:orderId,status:orderStatus}]};
    if(sql.includes('as invoker')) return {rows:[{invoker,item:visibleItem}]};
    if(sql.includes('select id from public.ordens_servico where')) return {rows:[{id:orderId}]};
    if(sql.includes('select id from public.itens_ordem_servico where')) return {rows:visibleItem?[{id:itemId}]:[]};
    if(sql.includes('select public.registrar_posicao_item_rol')) return {rows:[{result:{orderId,allItemsPositioned:true,readyForCustomer:true}}]};
    if(sql.includes('select posicao_prateleira from')) return {rows:[{posicao_prateleira:updated?'Cabideiro 001':'anterior'}]};
    if(sql.includes('with occupied as')) return {rows:[{id:positionId,total:'2'}]};
    if(sql.startsWith('insert into') && sql.includes('generate_series')) return {rows:Array.from({length:554},()=>({id:positionId}))};
    if(sql.includes('from public.pdv_posicoes_armazenamento') || sql.startsWith('insert into') || sql.startsWith('update public.pdv_') || sql.startsWith('delete from')) return {rows:rows ?? [{id:positionId,...values}]};
    throw new Error('Unexpected SQL '+sql);
  }};
  const authService={ async authenticate(token,callback,options) { assert.equal(token,'valid'); calls.push({options}); return callback({client,account:{id:actorId}}); } };
  return {calls,pdv:createPdvService({authService,positionsEnabled:true})};
}

test('posições adicionais ficam bloqueadas por padrão',async()=>{
  const pdv=createPdvService({authService:{authenticate(){throw new Error('não deve autenticar');}}});
  await assert.rejects(pdv.storagePositions({...scope,action:'list'}), e=>e.status===503);
  await assert.rejects(pdv.storageOccupancy({...scope,positionIds:[positionId]}), e=>e.status===503);
});

test('catálogo usa escopo, RLS e módulo adequado; paginação e filtros são limitados',async()=>{
  const f=fixture({rows:Array.from({length:201},()=>({id:positionId,...values}))});
  const result=await f.pdv.storagePositions({...scope,action:'list',page:2});
  assert.equal(result.items.length,200); assert.equal(result.hasMore,true);
  assert.deepEqual(f.calls.find(x=>x.sql?.includes('as dev_database')).params[2],['caixa','ordens']);
  const select=f.calls.find(x=>x.sql?.includes('from public.pdv_posicoes_armazenamento'));
  assert.deepEqual(select.params,[tenantId,'residencial',false,200]);
  assert.match(select.sql,/tenant_id=private.current_tenant_id\(\)/); assert.match(select.sql,/area=\$2/);
  const admin=fixture(); await admin.pdv.storagePositions({...scope,action:'manage-list'});
  assert.deepEqual(admin.calls.find(x=>x.sql?.includes('as dev_database')).params[2],['configuracoes']);
  for(const security of [{tenant:false},{area:false},{module:false},{actor:false},{rls:false},{dev_database:false},{api:false}]) {
    const denied=fixture({security}); await assert.rejects(denied.pdv.storagePositions({...scope,action:'list'}),e=>[403,503].includes(e.status));
    assert.equal(denied.calls.some(x=>x.sql?.includes('from public.pdv_posicoes_armazenamento where')),false);
  }
});

test('CRUD e padrão exigem módulo, dados estritos, guarda de triggers e comparação concorrente',async()=>{
  for(const action of ['create','update','delete','seed']) {
    const f=fixture(); const input={...scope,action,...(action==='create'?{values}:{}),...(['update','delete'].includes(action)?{id:positionId,expected:values}:{}),...(action==='update'?{values:{...values,ativo:false}}:{})};
    const result=await f.pdv.storagePositions(input);
    assert.deepEqual(f.calls.find(x=>x.sql?.includes('as dev_database')).params[2],['configuracoes']);
    assert.equal(f.calls[0].options.readOnly,false);
    if(action==='seed') assert.equal(result.count,554);
    if(action==='update' || action==='delete') assert.match(f.calls.at(-1).sql,/is not distinct from/);
    const unsafe=fixture({safe:false}); await assert.rejects(unsafe.pdv.storagePositions(input),e=>e.status===503);
    assert.equal(unsafe.calls.some(x=>x.sql?.startsWith('insert into') || x.sql?.startsWith('update public.pdv_') || x.sql?.startsWith('delete from')),false);
  }
  const conflict=fixture({rows:[]}); await assert.rejects(conflict.pdv.storagePositions({...scope,action:'delete',id:positionId,expected:values}),e=>e.status===409);
  for(const bad of [{...scope,action:'create',values:{...values,tenant_id:tenantId}},{...scope,action:'list',page:-1},{...scope,action:'create',values:{...values,nome_exibicao:'x'.repeat(101)}},{...scope,action:'delete',id:positionId,expected:values,extra:1}]) await assert.rejects(fixture().pdv.storagePositions(bad),e=>e.status===400);
});

test('ocupação limita posições, áreas e empresa e conta somente ROLs visíveis',async()=>{
  const f=fixture(); const result=await f.pdv.storageOccupancy({...scope,positionIds:[positionId]});
  assert.equal(result.items[0].total,'2');
  const query=f.calls.at(-1); assert.deepEqual(query.params,[tenantId,'residencial',[positionId]]);
  assert.match(query.sql,/o.tenant_id=i.tenant_id/); assert.match(query.sql,/c.tenant_id=o.tenant_id/); assert.match(query.sql,/private.can_access_area/);
  for(const ids of [[],[positionId,positionId],Array(201).fill(positionId)]) await assert.rejects(fixture().pdv.storageOccupancy({...scope,positionIds:ids}),e=>e.status===400);
});

test('posição verifica ROL, item, função invoker, bloqueios e confirmação persistida',async()=>{
  const f=fixture(); const input={...scope,orderId,itemId,position:'Cabideiro 001'};
  assert.equal((await f.pdv.position(input)).orderId,orderId);
  assert.equal(f.calls.filter(x=>x.sql?.includes('for update')).length,2);
  assert.match(f.calls.at(-1).sql,/tenant_id=private.current_tenant_id/);
  for(const option of [{updated:false},{invoker:false},{visibleItem:false},{orderStatus:'entregue'}]) await assert.rejects(fixture(option).pdv.position(input),e=>[404,409,503].includes(e.status));
  await assert.rejects(fixture().pdv.position({...scope,orderId,itemId}),e=>e.status===400);
});

test('rotas HTTP de posições exigem autenticação própria',async()=>{
  const f=fixture(); const config={cookieSecure:false,corsOrigins:new Set(),requestBodyLimitBytes:4096,requestTimeoutMs:5000,trustProxy:false};
  const server=createApiServer({auth:{},pdv:f.pdv,config,pool:{},logger:{info(){},error(){}}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try { for(const path of ['/v1/pdv/storage-positions','/v1/pdv/storage-occupancy']) {
    const url=`http://127.0.0.1:${server.address().port}${path}`;
    assert.equal((await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,401);
    const payload=path.endsWith('positions')?{tenantId,area:'residencial',action:'list'}:{tenantId,area:'residencial',positionIds:[positionId]};
    assert.equal((await fetch(url,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer valid'},body:JSON.stringify(payload)})).status,200);
  }} finally { await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve())); }
});
