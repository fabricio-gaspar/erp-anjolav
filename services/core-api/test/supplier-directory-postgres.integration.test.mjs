import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createSupplierDirectoryService } from '../src/supplier-directory-service.mjs';

// Only a fresh throwaway database on the private, internal Docker network.
const enabled = process.env.SUPPLIER_TEST_DISPOSABLE === '1';
test('PostgreSQL descartável: RLS, empresa, módulo e área', { skip: !enabled }, async () => {
  const url = new URL(process.env.SUPPLIER_TEST_DATABASE_URL || '');
  assert.equal(url.hostname, 'supplier-test-db');
  assert.equal(url.pathname, '/anjolav_acl_clone_supplier_test');
  const pool = new pg.Pool({ connectionString: url.toString() });
  const tenantA = '00000000-0000-4000-8000-000000000001';
  const tenantB = '00000000-0000-4000-8000-000000000002';
  const actor = '00000000-0000-4000-8000-000000000003';
  try {
    assert.equal((await pool.query("select to_regclass('public.fornecedores') as t")).rows[0].t, null);
    await pool.query(`create role anjolav_api nologin nosuperuser nobypassrls;
      create schema auth; create schema private;
      create function auth.uid() returns uuid language sql stable as $$ select current_setting('test.actor')::uuid $$;
      create function private.current_tenant_id() returns uuid language sql stable as $$ select current_setting('test.tenant')::uuid $$;
      create function private.has_any_module_access(text[]) returns boolean language sql stable as $$ select current_setting('test.module')='true' $$;
      create function private.can_access_area(text) returns boolean language sql stable as $$ select current_setting('test.area')=$1 $$;
      create table public.fornecedores (id uuid primary key,tenant_id uuid not null,nome text not null,categoria text,telefone text,email text,ativo boolean not null);
      alter table public.fornecedores enable row level security;
      create policy supplier_read on public.fornecedores for select to anjolav_api using (tenant_id=private.current_tenant_id());
      grant usage on schema public,private,auth to anjolav_api;
      grant execute on function auth.uid(), private.current_tenant_id(), private.has_any_module_access(text[]),private.can_access_area(text) to anjolav_api;
      grant select(id,tenant_id,nome,categoria,telefone,email,ativo) on public.fornecedores to anjolav_api;`);
    await pool.query('insert into public.fornecedores values ($1,$2,$3,null,null,null,true),($4,$5,$6,null,null,null,true)',
      ['10000000-0000-4000-8000-000000000001',tenantA,'Empresa A','10000000-0000-4000-8000-000000000002',tenantB,'Empresa B']);
    let claims = { tenant: tenantA, module: 'true', area: 'industrial', actor };
    const authService = { authenticate: async (token, fn, options) => {
      assert.equal(token, 'fake'); assert.deepEqual(options, { readOnly: true });
      const client = await pool.connect();
      try {
        await client.query('begin read only');
        await client.query('set local role anjolav_api');
        for (const [key,value] of Object.entries(claims)) await client.query('select set_config($1,$2,true)', [`test.${key}`,value]);
        // The fixture cannot reproduce the audited production helper hashes/owner.
        // Keep this one preflight mocked; all authorization and data SQL is real.
        const scoped = { query: (sql, params) => sql.includes('as owner_ok') ? Promise.resolve({ rows: [{ owner_ok: true, bad: '0' }] }) : client.query(sql, params) };
        return await fn({ client: scoped, account: { id: actor } });
      } finally { await client.query('rollback'); client.release(); }
    } };
    const service = createSupplierDirectoryService({ authService });
    const search = () => service.search({ tenantId: tenantA, area: 'industrial', term: '', page: 1, accessToken: 'fake' });
    assert.deepEqual((await search()).items.map(x => x.nome), ['Empresa A']);
    for (const update of [{ tenant: tenantB }, { module: 'false' }, { area: 'central' }, { actor: tenantB }]) {
      claims = { tenant: tenantA, module: 'true', area: 'industrial', actor, ...update };
      await assert.rejects(search(), e => e.status === 403);
    }
    claims = { tenant: tenantA, module: 'true', area: 'industrial', actor };
    await pool.query('alter table public.fornecedores disable row level security');
    await assert.rejects(search(), e => e.status === 503);
  } finally { await pool.end(); }
});
