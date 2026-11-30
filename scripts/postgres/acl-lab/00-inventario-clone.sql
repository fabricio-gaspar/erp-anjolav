\set ON_ERROR_STOP on
-- Apenas catálogos; não retorna linhas de negócio. Usar somente no clone.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog;

SELECT current_database() AS banco, current_user AS operador,
       current_setting('server_version_num') AS versao;

SELECT n.nspname AS schema, p.proname AS nome,
       pg_get_function_identity_arguments(p.oid) AS argumentos,
       pg_get_userbyid(p.proowner) AS owner, r.rolsuper, r.rolbypassrls,
       p.prosecdef, md5(pg_get_functiondef(p.oid)) AS definicao_md5,
       p.proconfig AS configuracao,
       EXISTS (SELECT 1 FROM pg_depend d
               WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid
                 AND d.refclassid='pg_extension'::regclass AND d.deptype='e') AS membro_extensao,
       COALESCE((SELECT jsonb_agg(jsonb_build_object(
                  'grantee', COALESCE(gr.rolname,'PUBLIC'),
                  'grantor', COALESCE(ga.rolname,'?'),
                  'privilege', a.privilege_type, 'grantable', a.is_grantable)
                  ORDER BY COALESCE(gr.rolname,'PUBLIC'))
                FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
                LEFT JOIN pg_roles gr ON gr.oid=a.grantee
                LEFT JOIN pg_roles ga ON ga.oid=a.grantor), '[]'::jsonb) AS acl
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
JOIN pg_roles r ON r.oid=p.proowner
WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef
ORDER BY n.nspname,p.proname,pg_get_function_identity_arguments(p.oid);

SELECT r.rolname, r.rolsuper, r.rolbypassrls, r.rolcanlogin, r.rolinherit,
       r.rolcreaterole, r.rolcreatedb, r.rolreplication
FROM pg_roles r WHERE r.rolname IN ('anjolav_api','authenticated','anjolav_acl_quarantine');

SELECT parent.rolname AS papel, child.rolname AS membro, m.admin_option,
       m.inherit_option, m.set_option
FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid
JOIN pg_roles child ON child.oid=m.member
WHERE parent.rolname IN ('anjolav_api','authenticated','anjolav_acl_quarantine')
   OR child.rolname IN ('anjolav_api','authenticated','anjolav_acl_quarantine')
ORDER BY 1,2;

SELECT n.nspname, pg_get_userbyid(n.nspowner) AS owner, n.nspacl
FROM pg_namespace n WHERE n.nspname IN ('public','private','auth','storage','app_auth');
SELECT d.defaclrole::regrole AS owner, COALESCE(n.nspname,'<global>') AS schema,
       d.defaclobjtype, d.defaclacl
FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace;
SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies WHERE (schemaname,tablename) IN
  (('public','clientes'),('private','pdv_cliente_termos'),('public','funcionarios'),
   ('public','tenant_memberships'),('public','tenants'),('public','area_permissoes'),
   ('public','modulo_permissoes'),('public','tenant_security_settings'),
   ('public','platform_administrators'),('storage','objects'))
ORDER BY 1,2,3;
SELECT n.nspname, c.relname, pg_get_userbyid(c.relowner) AS owner,
       c.relrowsecurity, c.relforcerowsecurity, c.relacl
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE (n.nspname,c.relname) IN
  (('public','clientes'),('private','pdv_cliente_termos'),('public','funcionarios'),
   ('public','tenant_memberships'),('public','tenants'),('public','area_permissoes'),
   ('public','modulo_permissoes'),('public','tenant_security_settings'),
   ('public','platform_administrators'),('storage','objects'))
ORDER BY 1,2;
COMMIT;

