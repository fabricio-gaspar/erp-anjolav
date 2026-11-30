import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import pg from "pg";
import { createJwt } from "../src/crypto.mjs";
import { createAuthService } from "../src/auth-service.mjs";
import { createCustomerService } from "../src/customer-service.mjs";

const tenant = "00000000-0000-4000-8000-000000000001";
const input = { accessToken: "token", tenantId: tenant, area: "residencial", term: "ana" };
const assertCode = (code) => (error) => error.code === code;

test("validation rejects invalid identifiers, terms, areas and pagination options", async () => {
  const authService = { authenticate: () => { throw Error("validation must run first"); } };
  const service = createCustomerService({ authService });
  for (const change of [{ tenantId: "x" }, { area: "central" }, { term: null }, { term: "a".repeat(2049) },
    { term: "a\0b" }, { limit: 20 }, { cursor: "!" }]) {
    await assert.rejects(service.search({ ...input, ...change }), assertCode("invalid_request"));
  }
  await assert.rejects(service.search({ ...input, accessToken: "" }), assertCode("invalid_session"));
});

test("fails closed if RLS or the API role is not active", async () => {
  for (const security of [
    { api_role: true, customer_rls: false, terms_rls: true, invoker: true },
    { api_role: true, customer_rls: true, terms_rls: false, invoker: true },
    { api_role: true, customer_rls: true, terms_rls: true, invoker: false },
    { api_role: false, customer_rls: true, terms_rls: true, invoker: true },
  ]) {
    let queries = 0;
    const service = createCustomerService({ authService: { authenticate: async (_, cb) => cb({ account: { id: randomUUID() },
      client: { query: async () => { queries++; return { rows: [security] }; } } }) } });
    await assert.rejects(service.search(input), assertCode("customer_security_unavailable"));
    assert.equal(queries, 1);
  }
});

// Explicit opt-in AND an exact disposable local database name are required.
const dbUrl = process.env.CORE_API_CUSTOMER_TEST_DATABASE_URL;
const enabled = process.env.CORE_API_CUSTOMER_TEST_DISPOSABLE === "1" && Boolean(dbUrl);

test("PostgreSQL: indexed PDV contract, RLS isolation and minimal grants", { skip: !enabled }, async () => {
  const url = new URL(dbUrl);
  assert.ok(["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname));
  assert.equal(url.pathname, "/anjolav_customer_service_test");
  const owner = new pg.Pool({ connectionString: dbUrl });
  let api;
  try {
    assert.equal((await owner.query("select current_database() as name")).rows[0].name, "anjolav_customer_service_test");
    // A fresh, exclusive test database is required. Never reset an existing DB.
    assert.equal((await owner.query("select to_regclass('public.clientes') as t")).rows[0].t, null);
    await owner.query(String.raw`
      create role anon nologin nosuperuser nobypassrls;
      create role authenticated nologin nosuperuser nobypassrls;
      create role anjolav_api nologin nosuperuser nobypassrls inherit;
      create role customer_test_login login password 'customer-login-only' nosuperuser nobypassrls inherit;
      grant authenticated to anjolav_api;
      grant anjolav_api to customer_test_login;
      create schema auth; create schema private; create schema app_auth;
      create table app_auth.accounts(id uuid primary key,email text,login_name text,password_hash text,must_activate boolean,account_status text,session_version integer);
      create table app_auth.refresh_tokens(id uuid primary key, family_id uuid, account_id uuid, revoked_at timestamptz, expires_at timestamptz);
      create table public.tenants(id uuid primary key,status text);
      create table public.tenant_memberships(user_id uuid,tenant_id uuid,enabled boolean,is_active boolean,role text);
      create table public.tenant_security_settings(tenant_id uuid,require_mfa_for_admins boolean);
      create table public.funcionarios(id uuid,user_id uuid,tenant_id uuid,ativo boolean);
      create table public.modulo_permissoes(funcionario_id uuid,tenant_id uuid,tem_acesso boolean,modulo_key text);
      create table public.area_permissoes(user_id uuid,tenant_id uuid,area text);
      create table public.clientes(id uuid primary key,tenant_id uuid not null,classificacao text not null,ativo boolean not null,
        razao_social text not null,nome_fantasia text,cpf_cnpj text,telefone text,telefone2 text,email text, observacoes text);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      -- These definitions reproduce the consulted catalog functions and policy;
      -- fixture tables contain only the columns needed for their predicates.
      create function private.current_tenant_id() returns uuid language sql stable security definer set search_path=public,private,auth,pg_temp as $$
        select m.tenant_id from public.tenant_memberships m join public.tenants t on t.id=m.tenant_id
        where m.user_id=auth.uid() and m.enabled and m.is_active and t.status='active' limit 1 $$;
      create function private.is_tenant_member(_tenant_id uuid) returns boolean language sql stable security definer set search_path=public,private,auth,pg_temp as $$
        select exists(select 1 from public.tenant_memberships m join public.tenants t on t.id=m.tenant_id
          where m.user_id=auth.uid() and m.tenant_id=_tenant_id and m.enabled and m.is_active and t.status='active') $$;
      create function private.is_tenant_admin_member(_tenant_id uuid) returns boolean language sql stable security definer set search_path=public,private,auth,pg_temp as $$
        select exists(select 1 from public.tenant_memberships m join public.tenants t on t.id=m.tenant_id
          where m.user_id=auth.uid() and m.tenant_id=_tenant_id and m.enabled and m.is_active and m.role in ('owner','admin') and t.status='active') $$;
      create function private.current_authenticator_assurance_level() returns text language sql stable set search_path=public,private,auth,pg_temp as $$
        select case when auth.jwt()->>'aal'='aal2' then 'aal2' else 'aal1' end $$;
      create function private.admin_mfa_satisfied(_tenant_id uuid) returns boolean language sql stable security definer set search_path=public,private,auth,pg_temp as $$
        select not coalesce((select require_mfa_for_admins from public.tenant_security_settings where tenant_id=_tenant_id),false)
          or private.current_authenticator_assurance_level()='aal2' $$;
      create function private.is_tenant_admin(_tenant_id uuid) returns boolean language sql stable security definer set search_path=public,private,auth,pg_temp as $$
        select private.is_tenant_admin_member(_tenant_id) and private.admin_mfa_satisfied(_tenant_id) $$;
      create function private.has_any_module_access(_modules text[]) returns boolean language sql stable security definer set search_path=public,private,auth,pg_temp as $$
        select auth.uid() is not null and private.is_tenant_member(private.current_tenant_id()) and
          (private.is_tenant_admin(private.current_tenant_id()) or exists(
            select 1 from public.funcionarios e join public.modulo_permissoes p on p.funcionario_id=e.id and p.tenant_id=e.tenant_id
            where e.user_id=auth.uid() and e.tenant_id=private.current_tenant_id() and e.ativo and p.tem_acesso and p.modulo_key=any(_modules))) $$;
      create function private.can_access_area(_area text) returns boolean language sql stable security definer set search_path=public,private,auth,pg_temp as $$
        select auth.uid() is not null and private.is_tenant_member(private.current_tenant_id()) and
          (private.is_tenant_admin(private.current_tenant_id()) or exists(select 1 from public.area_permissoes p
            where p.user_id=auth.uid() and p.tenant_id=private.current_tenant_id() and
              (p.area='central' or p.area=case when lower(coalesce(_area,''))='domestico' then 'residencial' else lower(coalesce(_area,'')) end))) $$;
      alter table public.clientes enable row level security;
      create policy tenant_select on public.clientes for select to authenticated using
        (tenant_id=(select private.current_tenant_id()) and (select private.has_any_module_access('{clientes,ordens,agenda,faturamento,caixa,dashboard,relatorios}'::text[])) and private.can_access_area(classificacao));
      revoke all on schema private,auth,app_auth from public;
      revoke all on all functions in schema private,auth from public;
      revoke all on all tables in schema public,app_auth from public,authenticated,anjolav_api;
      grant usage on schema auth,private,public,app_auth to anjolav_api;
      grant execute on function auth.uid() to anjolav_api;
      grant execute on function private.current_tenant_id(), private.has_any_module_access(text[]), private.can_access_area(text) to anjolav_api;
      grant select(id,email,login_name,password_hash,must_activate,account_status,session_version) on app_auth.accounts to anjolav_api;
      grant update(session_version) on app_auth.accounts to anjolav_api; -- SELECT FOR UPDATE in authenticate
      grant select(id,family_id,account_id,revoked_at,expires_at) on app_auth.refresh_tokens to anjolav_api;
      grant select(id,tenant_id,classificacao,ativo,razao_social,nome_fantasia,cpf_cnpj,telefone,email) on public.clientes to anjolav_api;
    `);
    // Install the exact repository migration, including its SECURITY INVOKER
    // function, index, trigger, policy and authenticated grants.
    const migration = await readFile(new URL("../../../supabase/migrations/20261128141624_busca_clientes_pdv_sob_demanda.sql", import.meta.url), "utf8");
    await owner.query(migration);
    const companyA = randomUUID(), companyB = randomUUID();
    const users = Object.fromEntries(["dom", "ind", "other", "noModule", "noMember", "admin"].map((name) => [name, randomUUID()]));
    const sessions = Object.fromEntries(Object.keys(users).map((name) => [name, randomUUID()]));
    await owner.query("insert into public.tenants values ($1,'active'),($2,'active')", [companyA, companyB]);
    await owner.query("insert into public.tenant_security_settings values ($1,true)", [companyA]);
    for (const [name, userId] of Object.entries(users)) {
      const emp = randomUUID(), company = name === "other" ? companyB : companyA;
      await owner.query("insert into app_auth.accounts values ($1,$2,$2,null,false,'active',1)", [userId, name]);
      await owner.query("insert into app_auth.refresh_tokens values ($1,$2,$3,null,now()+interval '1 hour')", [sessions[name], randomUUID(), userId]);
      if (name !== "noMember") await owner.query("insert into public.tenant_memberships values ($1,$2,true,true,$3)", [userId, company, name === "admin" ? "admin" : "member"]);
      await owner.query("insert into public.funcionarios values ($1,$2,$3,true)", [emp,userId,company]);
      if (!["noModule", "admin"].includes(name)) await owner.query("insert into public.modulo_permissoes values ($1,$2,true,'clientes')", [emp,company]);
      if (name !== "admin") await owner.query("insert into public.area_permissoes values ($1,$2,$3)", [userId,company,name === "ind" ? "industrial" : "residencial"]);
    }
    const fixtures = [
      [companyA,"domestico",true,"Ana Alpha","111.222.333-44"], [companyA,"domestico",true,"Ana Alpha","555.666.777-88"],
      [companyA,"domestico",true,"Ána Beta",null], [companyA,"domestico",false,"Ana Inativa",null],
      [companyA,"industrial",true,"Ana Industrial",null], [companyB,"domestico",true,"Ana Outra",null],
    ];
    for (const [company,classification,active,name,document] of fixtures) {
      await owner.query("insert into public.clientes(id,tenant_id,classificacao,ativo,razao_social,cpf_cnpj,email,observacoes) values ($1,$2,$3,$4,$5,$6,$7,'segredo')",
        [randomUUID(),company,classification,active,name,document,`${name.replaceAll(" ", "").toLowerCase()}@example.test`]);
    }
    const apiUrl = new URL(dbUrl); apiUrl.username = "customer_test_login"; apiUrl.password = "customer-login-only";
    api = new pg.Pool({ connectionString: apiUrl.toString(), max: 2 });
    const config = { jwtAccessSecret: "j".repeat(48), dbStatementTimeoutMs: 8000, dbLockTimeoutMs: 2000 };
    const authService = createAuthService({ pool: api, config });
    const service = createCustomerService({ authService });
    const token = (name, aal = "aal1") => createJwt({ sub: users[name], sid: sessions[name], sv: 1, aal, aud: "anjolav-api", typ: "access", exp: Math.floor(Date.now()/1000)+300 }, config.jwtAccessSecret);
    const search = (name, extra = {}, aal = "aal1") => service.search({ ...input, accessToken: token(name, aal), tenantId: companyA, ...extra });

    const original = await authService.authenticate(token("dom"), async ({ client }) =>
      (await client.query("select * from public.buscar_clientes_pdv($1,$2,$3)", [companyA, "residencial", "ana"])).rows);
    const found = await search("dom");
    assert.deepEqual(found, { items: original });
    assert.equal(found.items.length, 3);
    assert.deepEqual(Object.keys(found.items[0]).sort(), ["cpf_cnpj","email","id","nome_fantasia","razao_social","telefone"].sort());
    assert.equal((await search("dom", { term: "111222" })).items.length, 1);
    assert.equal((await search("dom", { term: "ANA BETA" })).items[0].razao_social, "Ána Beta");
    assert.equal((await search("dom", { term: "lph" })).items.length, 0); // No arbitrary substring matching.
    assert.equal((await search("dom", { term: " " })).items.length, 0);
    assert.equal((await search("dom", { term: "a".repeat(121) })).items.length, 0);
    assert.equal((await search("dom", { term: "%%%" })).items.length, 0);
    assert.equal((await search("ind", { area: "industrial" })).items[0].razao_social, "Ana Industrial");
    for (const [user, options] of [["dom", { area:"industrial" }], ["ind", {}], ["other", {}], ["noModule", {}], ["noMember", {}], ["admin", {}]]) {
      await assert.rejects(search(user, options), assertCode("customer_search_forbidden"));
    }
    assert.equal((await search("other", { tenantId: companyB })).items[0].razao_social, "Ana Outra");
    assert.equal((await search("admin", {}, "aal2")).items.length, 3);
    // The index trigger is used when data changes, and the original hard limit
    // applies without a cursor even if many matching customers exist.
    for (let i = 0; i < 25; i++) await owner.query(
      "insert into public.clientes(id,tenant_id,classificacao,ativo,razao_social) values($1,$2,'domestico',true,$3)",
      [randomUUID(), companyA, `Limite ${String(i).padStart(2, "0")}`]);
    assert.equal((await search("dom", { term:"limite" })).items.length, 20);
    const indexed = await owner.query("select count(*)::int as n from private.pdv_cliente_termos where tenant_id=$1 and area='residencial' and chave like 'limite%'", [companyA]);
    assert.ok(indexed.rows[0].n >= 25);
    // Force index eligibility for this tiny fixture. This is not a production
    // benchmark, but verifies that the actual bounded candidate query has a
    // usable index under the RLS-constrained API role.
    const plan = await authService.authenticate(token("dom"), async ({ client }) => {
      await client.query("set local enable_seqscan = off");
      return (await client.query(String.raw`explain (costs off)
        select k.chave,k.cliente_id from private.pdv_cliente_termos k
        where k.tenant_id=$1 and k.area='residencial'
          and k.chave >= 'limite' collate "C" and k.chave < ('limite' || U&'\+10FFFF') collate "C"
          and (k.chave,k.cliente_id) > ('' collate "C",'00000000-0000-0000-0000-000000000000'::uuid)
        order by k.chave,k.cliente_id limit 20`, [companyA])).rows.map((r) => r["QUERY PLAN"]).join("\n");
    });
    assert.match(plan, /Index (?:Only )?Scan using pdv_cliente_termos_pkey/);
    assert.match(plan, /Index Cond:/);
    await assert.rejects(search("dom", { cursor:"anything" }), assertCode("invalid_request"));
    await assert.rejects(search("dom", { limit:20 }), assertCode("invalid_request"));
    await assert.rejects(service.search({ ...input, tenantId: companyA, accessToken: "forged" }), assertCode("invalid_session"));
    await owner.query("update app_auth.refresh_tokens set revoked_at=now() where id=$1", [sessions.dom]);
    await assert.rejects(search("dom"), assertCode("invalid_session"));
    const privilege = await owner.query(`select has_table_privilege('anjolav_api','public.clientes','INSERT') as ins,
      has_table_privilege('anjolav_api','public.clientes','UPDATE') as upd,
      has_table_privilege('anjolav_api','public.clientes','DELETE') as del,
      has_column_privilege('anjolav_api','public.clientes','observacoes','SELECT') as notes,
      has_table_privilege('anjolav_api','public.tenant_memberships','SELECT') as membership,
      has_column_privilege('anjolav_api','public.clientes','telefone2','SELECT') as secondary_phone,
      has_table_privilege('anjolav_api','private.pdv_cliente_termos','SELECT') as terms_select,
      has_table_privilege('anjolav_api','private.pdv_cliente_termos','INSERT') as terms_insert,
      has_function_privilege('anjolav_api','public.buscar_clientes_pdv(uuid,text,text)','EXECUTE') as search_execute,
      has_function_privilege('anjolav_api','private.pdv_normalizar_termo(text)','EXECUTE') as normalize_execute`);
    assert.deepEqual(privilege.rows[0], { ins:false, upd:false, del:false, notes:false, membership:false, secondary_phone:false, terms_select:true, terms_insert:false, search_execute:true, normalize_execute:true });
    // Fail closed for a missing grant, disabled RLS on either relation, or a
    // function altered to SECURITY DEFINER. Mutations affect only this DB.
    await owner.query("revoke execute on function private.pdv_normalizar_termo(text) from authenticated");
    await assert.rejects(search("ind", { area:"industrial" }), (error) => error.code === "42501");
    await owner.query("grant execute on function private.pdv_normalizar_termo(text) to authenticated");
    await owner.query("alter table private.pdv_cliente_termos disable row level security");
    await assert.rejects(search("ind", { area:"industrial" }), assertCode("customer_security_unavailable"));
    await owner.query("alter table private.pdv_cliente_termos enable row level security");
    await owner.query("alter function public.buscar_clientes_pdv(uuid,text,text) security definer");
    await assert.rejects(search("ind", { area:"industrial" }), assertCode("customer_security_unavailable"));
    await owner.query("alter function public.buscar_clientes_pdv(uuid,text,text) security invoker");
    await owner.query("alter table public.clientes disable row level security");
    await assert.rejects(search("ind", { area:"industrial" }), assertCode("customer_security_unavailable"));
  } finally {
    if (api) await api.end();
    await owner.end();
  }
});
