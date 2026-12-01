import { createHash } from "node:crypto";

const BODY_SHA = "613f725cb38ebf8e95e9c87b6120a44e8f355d216e49216487ba498b7b03e7db";
const CONTEXT = Object.freeze([
  ["private.current_tenant_id()", "b89b7ae3e805d8a0df19c4c75f60c2de", true],
  ["private.is_tenant_admin(uuid)", "355147c5fbf91d77052861b9e5475205", true],
  ["private.is_tenant_admin_member(uuid)", "5b959d6ce6e39324ae99f8678c459690", true],
  ["private.admin_mfa_satisfied(uuid)", "f8fd89367a9850a6951b349b1b176fec", true],
  ["private.is_tenant_member(uuid)", "e6b02d9842d265883fe3f83861f958fb", true],
  ["private.is_platform_admin(uuid)", "c342b17acbeee019a82eab52ee2113ac", true],
  ["auth.uid()", "ea3b41bf29e2ad573067939329aa088e", false],
  ["auth.jwt()", "20054548ba2003f61a6bcb472175700b", false],
  ["private.current_authenticator_assurance_level()", "ac079341245725b781cce356ddff0fe9", false],
]);
export async function checkAdminActivationSecurity(client, unavailable) {
  await client.query("set local search_path=pg_catalog");
  const { rows: [row] } = await client.query(`select p.prosrc,p.prosecdef,
    p.proconfig @> array['search_path=pg_catalog, pg_temp','row_security=on']::text[] as settings,
    r.rolname as owner, not (r.rolcanlogin or r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication) as owner_safe,
    not exists(select 1 from pg_auth_members m where m.roleid=r.oid or m.member=r.oid) as owner_unshared,
    not exists(select 1 from pg_proc other where other.proowner=r.oid and other.oid<>p.oid) as only_helper,
    not exists(select 1 from pg_namespace n where n.nspname in ('public','private','auth') and has_schema_privilege(r.oid,n.oid,'CREATE')) as no_create,
    not exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      where a.grantee not in (p.proowner,'anjolav_api'::regrole)) as acl_safe,
    has_function_privilege('anjolav_api',p.oid,'EXECUTE') as api_execute,
    current_user='anjolav_api' as api_role,
    coalesce((select c.relrowsecurity and not pg_has_role(r.oid,c.relowner,'MEMBER') from pg_class c where c.oid=to_regclass('public.tenant_memberships')),false) as memberships_rls,
    coalesce((select c.relrowsecurity and not pg_has_role(r.oid,c.relowner,'MEMBER') from pg_class c where c.oid=to_regclass('public.funcionarios')),false) as employees_rls,
    coalesce((select bool_and(c.relrowsecurity and not pg_has_role(r.oid,c.relowner,'MEMBER')) and count(*)=3
      from pg_class c where c.oid in (to_regclass('auth.users'),to_regclass('auth.identities'),to_regclass('auth.mfa_factors'))),false) as legacy_rls
    from pg_proc p join pg_roles r on r.oid=p.proowner
    where p.oid=to_regprocedure('private.anjolav_activation_scope(uuid,uuid,uuid,text)')`);
  if (!row || row.prosecdef !== true || row.settings !== true || row.owner !== "anjolav_activation_scope_owner" ||
      row.owner_safe !== true || row.owner_unshared !== true || row.only_helper !== true || row.no_create !== true || row.acl_safe !== true ||
      row.api_execute !== true || row.api_role !== true || row.memberships_rls !== true || row.employees_rls !== true || row.legacy_rls !== true ||
      createHash("sha256").update(row.prosrc).digest("hex") !== BODY_SHA) throw unavailable();
  const { rows: [privileges] } = await client.query(`select
    not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','private','auth','storage','app_auth') and c.relkind in ('r','p','v','m','f') and (
        has_table_privilege('anjolav_activation_scope_owner',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        or has_any_column_privilege('anjolav_activation_scope_owner',c.oid,'INSERT,UPDATE,REFERENCES')
        or ((n.nspname,c.relname) not in (('public','tenant_memberships'),('public','funcionarios'),
          ('auth','users'),('auth','identities'),('auth','mfa_factors')) and
          (has_table_privilege('anjolav_activation_scope_owner',c.oid,'SELECT') or
           has_any_column_privilege('anjolav_activation_scope_owner',c.oid,'SELECT')))))
    and not exists(select 1 from (values ('public','tenant_memberships',array['user_id','tenant_id','enabled','is_active']),
      ('public','funcionarios',array['user_id','tenant_id','ativo']),('auth','users',array['id','encrypted_password','is_sso_user']),
      ('auth','identities',array['user_id','provider']),('auth','mfa_factors',array['user_id'])) x(schema_name,rel,allowed)
      join pg_namespace n on n.nspname=x.schema_name join pg_class c on c.relnamespace=n.oid and c.relname=x.rel
      where has_table_privilege('anjolav_activation_scope_owner',c.oid,'SELECT') or exists (
        select 1 from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
          and not (a.attname=any(x.allowed)) and has_column_privilege('anjolav_activation_scope_owner',c.oid,a.attnum,'SELECT'))) as scope_safe,
    not has_table_privilege('anjolav_api','app_auth.admin_activation_audit','SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('anjolav_api','app_auth.admin_activation_audit','SELECT,UPDATE,REFERENCES')
      and not has_table_privilege('anjolav_api','app_auth.admin_activation_tokens','UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not exists(select 1 from pg_attribute a where a.attrelid='app_auth.admin_activation_tokens'::regclass
        and a.attnum>0 and not a.attisdropped and a.attname<>'consumed_at'
        and has_column_privilege('anjolav_api',a.attrelid,a.attnum,'UPDATE')) as audit_safe`);
  if (privileges?.scope_safe !== true || privileges.audit_safe !== true) throw unavailable();
  const { rows: [context] } = await client.query(`select exists(select 1 from pg_roles r where r.rolname='anjolav_context_owner'
      and not (r.rolcanlogin or r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication)
      and not exists(select 1 from pg_auth_members m where m.roleid=r.oid or m.member=r.oid)
      and not exists(select 1 from pg_namespace n where n.nspname in ('public','private','auth') and has_schema_privilege(r.oid,n.oid,'CREATE'))
      and not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where c.relowner=r.oid and c.relkind in ('r','p','v','m','f') and n.nspname in ('public','private','auth','app_auth','storage'))
      and not exists(select 1 from pg_namespace n cross join lateral aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
        left join pg_roles grantee on grantee.oid=a.grantee where n.nspname in ('public','private','auth')
          and a.privilege_type='CREATE' and a.grantee<>n.nspowner and (a.grantee=0 or not coalesce(grantee.rolsuper,false)))
      and not exists(select 1 from pg_namespace n join pg_roles owner on owner.oid=n.nspowner
        where n.nspname in ('public','private','auth') and not owner.rolsuper
          and not (owner.rolname='pg_database_owner' and exists(select 1 from pg_database d join pg_roles dbowner on dbowner.oid=d.datdba
            where d.datname=current_database() and dbowner.rolsuper)))) as owner_safe,
    (select count(*) from unnest($1::text[],$2::text[],$3::boolean[]) e(sig,digest,definer)
      left join pg_proc p on p.oid=to_regprocedure(e.sig)
      where p.oid is null or p.prosecdef is distinct from e.definer
        or md5(pg_get_functiondef(p.oid)) is distinct from e.digest
        or (e.definer and pg_get_userbyid(p.proowner) is distinct from 'anjolav_context_owner')
        or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0)) as bad`,
    [CONTEXT.map(x => x[0]), CONTEXT.map(x => x[1]), CONTEXT.map(x => x[2])]);
  if (context?.owner_safe !== true || context.bad !== "0") throw unavailable();
}
