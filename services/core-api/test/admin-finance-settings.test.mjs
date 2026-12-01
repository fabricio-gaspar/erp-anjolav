import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdminFinanceSettingsService } from '../src/admin-finance-settings-service.mjs';
import { loadConfig } from '../src/config.mjs';

const tenantId = '00000000-0000-4000-8000-000000000001';
const actor = '00000000-0000-4000-8000-000000000002';
const id = '00000000-0000-4000-8000-000000000003';
const security = { api:true, dev:true, rls:true, actor:true, tenant:true, member_admin:true, admin:true, mfa:true, active_employee:true };
const category = { nome:'Lavagem', tipo:'receita', cor:'blue', ordem:1, ativo:true };
const center = { nome:'Loja', descricao:null, ativo:true };
const base = { accessToken:'token', tenantId, kind:'category', action:'list', page:1 };
function setup({ state=security, shape=true, result=[{ id, ...category }], visible=true } = {}) {
  const calls=[];
  const service = createAdminFinanceSettingsService({ authService:{ authenticate:async (token, cb, options) => {
    assert.equal(token,'token'); calls.push({ options });
    return cb({ account:{ id:actor }, client:{ query:async (sql, params) => {
      calls.push({ sql, params });
      if (sql.startsWith('set local')) return { rows:[] };
      if (sql.includes('as owner_ok')) return { rows:[{ owner_ok:true,bad:'0' }] };
      if (sql.includes('as member_admin')) return { rows:[state] };
      if (sql.includes('as safe')) return { rows:[{ safe:shape }] };
      if (sql.startsWith('select 1 from')) return { rows:visible ? [{}] : [] };
      return { rows:result };
    } } });
  } } });
  return { service,calls };
}
test('exige contexto administrativo, MFA, RLS, papel e banco DEV em cada operação', async () => {
  for (const field of Object.keys(security)) {
    const { service, calls }=setup({ state:{ ...security,[field]:false } });
    await assert.rejects(service.manage(base), e => e.status === (['api','dev','rls'].includes(field) ? 503 : 403));
    assert.equal(calls.filter(x => x.sql?.includes('from public.categorias_financeiras where')).length,0);
  }
});
test('valida formato, proíbe campos extras e mudanças do tipo vinculado ao histórico', async () => {
  const { service,calls }=setup();
  for (const change of [{tenantId:'bad'},{kind:'x'},{page:0},{action:'delete'},{extra:1}, {action:'create',values:{...category,tenant_id:tenantId}}, {action:'create',values:{...category,ordem:NaN}}, {action:'update',id,values:{...category,tipo:'despesa'},expected:category}]) {
    const candidate = {...base,...change};
    if (change.action && change.action !== 'list') delete candidate.page;
    await assert.rejects(service.manage(candidate), e => e.status === 400);
  }
  assert.equal(calls.length,0);
});
test('lista paginada por empresa e administrador sem interpolar dados', async () => {
  const { service,calls }=setup({ result:Array.from({length:101},(_,i)=>({ id:String(i),...category })) });
  const data=await service.manage({...base,page:2});
  assert.equal(data.items.length,100); assert.equal(data.hasMore,true);
  const call=calls.at(-1); assert.match(call.sql,/tenant_id=private.current_tenant_id\(\)/); assert.match(call.sql,/private.admin_mfa_satisfied/); assert.deepEqual(call.params,[tenantId,actor,100]);
  assert.deepEqual(calls[0].options,{readOnly:true});
});
test('cria e atualiza ambos cadastros somente com esquema e triggers verificados', async () => {
  for (const [kind,values] of [['category',category],['center',center]]) {
    const created=setup({result:[{id,...values}]});
    await created.service.manage({accessToken:'token',tenantId,kind,action:'create',values});
    assert.match(created.calls.at(-1).sql,/insert into public\./); assert.deepEqual(created.calls[0].options,{readOnly:false});
    const updated=setup({result:[{id,...values,ativo:false}]});
    await updated.service.manage({accessToken:'token',tenantId,kind,action:'update',id,values:{...values,ativo:false},expected:values});
    assert.match(updated.calls.at(-1).sql,/is not distinct from/); assert.match(updated.calls.at(-1).sql,/tenant_id=private.current_tenant_id/);
    const unsafe=setup({shape:false});
    await assert.rejects(unsafe.service.manage({accessToken:'token',tenantId,kind,action:'create',values}), e => e.status === 503);
    assert.equal(unsafe.calls.some(x => x.sql?.startsWith('insert into')),false);
  }
});
test('detecta conflito concorrente e registro fora da empresa', async () => {
  for (const [visible,status] of [[true,409],[false,404]]) {
    const {service}=setup({result:[],visible});
    await assert.rejects(service.manage({accessToken:'token',tenantId,kind:'center',action:'update',id,values:center,expected:center}),e => e.status===status);
  }
});
test('ativação é explícita e proibida fora de development', () => {
  const env={ANJOLAV_APP_ENV:'test', APP_ORIGIN:'https://dev.example.test', DATABASE_URL:'postgresql://user:password@database:5432/dev', AUTH_TOKEN_PEPPER:'a'.repeat(48), JWT_ACCESS_SECRET:'j'.repeat(48), REFRESH_TOKEN_PEPPER:'r'.repeat(48), MFA_ENCRYPTION_KEY:Buffer.alloc(32,7).toString('base64')};
  assert.equal(loadConfig(env).adminFinanceSettingsEnabled,false);
  assert.throws(() => loadConfig({...env, ANJOLAV_ADMIN_FINANCE_SETTINGS_ENABLED:'true'}), /exigem development/);
  assert.throws(() => loadConfig({...env, ANJOLAV_APP_ENV:'production', ANJOLAV_ADMIN_FINANCE_SETTINGS_ENABLED:'true'}), /exigem development/);
  assert.equal(loadConfig({...env, ANJOLAV_APP_ENV:'development', ANJOLAV_ADMIN_FINANCE_SETTINGS_ENABLED:'true'}).adminFinanceSettingsEnabled,true);
});

test('rota exige bearer e recusa token no corpo', async () => {
  const { createApiServer } = await import('../src/http.mjs');
  const config={cookieSecure:false,corsOrigins:new Set(),requestBodyLimitBytes:4096,requestTimeoutMs:5000,trustProxy:false};
  const f=setup();
  const server=createApiServer({auth:{},adminFinanceSettings:f.service,config,pool:{},logger:{info(){},error(){}}});
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  try {
    const url=`http://127.0.0.1:${server.address().port}/v1/admin/finance-settings`;
    const post=(payload,token) => fetch(url,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(payload)});
    const payload={tenantId,kind:"category",action:"list",page:1};
    assert.equal((await post(payload)).status,401);
    assert.equal((await post(base,'token')).status,400);
    const response=await post(payload,'token');
    assert.equal(response.status,200); assert.equal((await response.json()).data.items[0].nome,'Lavagem');
    assert.equal(response.headers.get('cache-control'),'no-store');
  } finally { await new Promise((resolve,reject) => server.close(e => e ? reject(e) : resolve())); }
});
