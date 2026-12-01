import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const root=new URL('../dist', import.meta.url).pathname;
const origin='https://dev.anjolav.wfdigital.com.br';
const tenant='00000000-0000-4000-8000-000000000001', account='00000000-0000-4000-8000-000000000002', id='00000000-0000-4000-8000-000000000003', aid='00000000-0000-4000-8000-000000000004';
const jwt=`eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({sub:account,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')}.x`;
const context={profile:{id:account,nome:'Operador',cargo:'operador',email:null,avatar_url:null,departamento:null},securityContext:{tenantId:tenant,isAdmin:false,requireMfaForAdmins:false,currentAal:'aal1',mfaSatisfied:true},tenantContext:{activeTenantId:tenant,tenants:[{id:tenant,name:'Teste',slug:'teste',role:'member',active:true}]}};
let customer={id,tipo_pessoa:'cnpj',classificacao:'domestico',razao_social:'Cliente Ficticio',cpf_cnpj:null,nome_fantasia:null,email:null,telefone:null,telefone2:null,contato:null,inscricao_estadual:null,inscricao_municipal:null,regime_tributario:'nao_contribuinte',observacoes:null,tabela_preco_tipo:'padrao',ativo:true,created_at:'2026-01-01',updated_at:'2026-01-01'};
let addresses=[]; const calls=[]; let unexpected=[];
const browser=await chromium.launch({headless:true}); const page=await browser.newPage(); page.on('pageerror', e=>unexpected.push(e.message));
await page.route('**/*',async route=>{
 const req=route.request(), u=new URL(req.url());
 if(u.origin!==origin){if (u.origin !== 'https://fonts.googleapis.com' && u.origin !== 'https://fonts.gstatic.com') unexpected.push('External request '+u.origin);return route.abort();}
 if(u.pathname.startsWith('/v1/')){
  const body=req.postDataJSON(), p=u.pathname; calls.push({p,body}); let data;
  if(p==='/v1/auth/login') data={state:'authenticated',context,accessToken:jwt,accessTokenExpiresIn:3600,refreshTokenExpiresAt:new Date(Date.now()+86400000).toISOString()};
  else if(p==='/v1/customers/directory/search') data={items:[{id,razao_social:customer.razao_social,nome_fantasia:null,cpf_cnpj:null,telefone:null,email:null}]};
  else if(p==='/v1/customers/edit/review') data={items:[]};
  else if(p==='/v1/customers/save'){ customer={...customer,razao_social:body.identity.legalName,classificacao:body.area==='industrial'?'industrial':'domestico'}; data={customer}; }
  else if(p==='/v1/customers/edit/get') data={customer};
  else if(p==='/v1/customers/edit/addresses') data={items:addresses};
  else if(p==='/v1/customers/address/save'){ const a=body.address; addresses=[{id:aid,cliente_id:id,tipo:a.type,nome:a.name||null,cep:a.postalCode||null,logradouro:a.street,numero:a.number||null,complemento:a.complement||null,bairro:a.neighborhood||null,cidade:a.city,uf:a.state,pais:a.country,instrucoes:a.instructions||null,principal:a.primary,ativo:true,latitude:a.latitude,longitude:a.longitude,created_at:'2026-01-01',updated_at:'2026-01-01'}]; data={address:addresses[0]}; }
  else {unexpected.push('Unknown API '+p);return route.fulfill({status:404,json:{error:{}}});}
  return route.fulfill({status:200,json:{data}});
 }
 let path=u.pathname.startsWith('/assets/')?u.pathname:'/index.html';
 try { let bytes=await readFile(root+path); let ext=path.split('.').pop(); return route.fulfill({status:200,body:bytes,contentType:({html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml'})[ext]||'application/octet-stream'}); } catch { return route.fulfill({status:404}); }
});
try {
 await page.goto(origin+'/pdv/domestico/clientes');
 await page.locator('#login').fill('teste'); await page.locator('#password').fill('senha'); await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await page.getByRole('button',{name:'Novo cliente'}).waitFor();
 await page.getByRole('button',{name:'Novo cliente'}).click();
 await page.locator('#client-legal-name').fill('Cliente Ficticio');
 await page.getByRole('button',{name:'Salvar e continuar'}).click();
 await page.locator('#client-address-postal-code').waitFor({timeout:10000});
 await page.locator('#client-address-street').fill('Rua Ficticia');
 await page.locator('#client-address-city').fill('São Paulo');
 // UF uses a native select.
 await page.locator('#client-address-state').selectOption('SP');
 await page.getByRole('button',{name:/Salvar endereço/i}).first().click();
 await page.waitForTimeout(300);
 assert(calls.some(c=>c.p==='/v1/customers/address/save'));
 await page.getByRole('button',{name:'Lista',exact:true}).click();
 await page.getByPlaceholder('Nome, CPF/CNPJ ou telefone...').fill('Cliente');
 await page.getByRole('button',{name:'Abrir'}).click();
 await page.locator('#client-legal-name').fill('Cliente Editado');
 await Promise.all([page.waitForResponse(r => r.url().endsWith('/v1/customers/save') && r.request().postDataJSON().identity.clientId === id), page.getByRole('button',{name:'Salvar alterações'}).click()]);
 assert(calls.some(c=>c.p==='/v1/customers/save' && c.body.identity.clientId===id && c.body.identity.legalName==='CLIENTE EDITADO'));
 for(const call of calls.filter(c=>c.p.startsWith('/v1/customers/'))) {assert.equal(call.body.tenantId,tenant);assert.equal(call.body.area,'residencial');}
 await page.evaluate(() => { globalThis.history.pushState({}, '', '/pdv/industrial/clientes'); globalThis.dispatchEvent(new globalThis.PopStateEvent('popstate')); });
 await page.getByRole('heading',{name:'Clientes industriais'}).waitFor();
 await page.getByRole('button',{name:'Novo cliente'}).click();
 await page.locator('#client-legal-name').fill('Cliente Industrial');
 await Promise.all([page.waitForResponse(r => r.url().endsWith('/v1/customers/save') && r.request().postDataJSON().area === 'industrial'), page.getByRole('button',{name:'Salvar cliente',exact:true}).click()]);
 assert(calls.some(c=>c.p==='/v1/customers/save' && c.body.area==='industrial' && c.body.tenantId===tenant && c.body.identity.classification==='industrial'));
 assert.deepEqual(unexpected,[]); console.log('Browser mock: login, cadastro, endereço, pesquisa e edição OK; nenhuma chamada externa.');
} catch(e) { console.error('Browser error:',e.message); console.error((await page.locator('body').innerText()).slice(0,3000)); console.error('errors',unexpected); process.exitCode=1; }
finally { await browser.close(); }
