\set ON_ERROR_STOP on
-- Somente metadados em cluster isolado; nenhum dado de clientes.
-- Antes de executar no clone: SET anjolav.acl_clone_guard='CLONE_ISOLADO_SEM_PRODUCAO';
BEGIN READ ONLY;
SET LOCAL search_path=pg_catalog;
DO $guard$
BEGIN
  IF current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$' OR
     current_setting('anjolav.acl_clone_guard',true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO' THEN
    RAISE EXCEPTION 'Exige cluster descartável identificado independentemente';
  END IF;
END
$guard$;
-- Os sete triggers informados devem ser conferidos integralmente, inclusive
-- nome, evento, condição, enabled, função, owner, corpo e função reutilizada.
SELECT t.tgname,t.tgenabled,pg_get_triggerdef(t.oid,true) AS trigger_def,
  p.oid::regprocedure AS function_name,pg_get_userbyid(p.proowner) AS function_owner,
  p.prosecdef,p.proconfig,md5(pg_get_functiondef(p.oid)) AS function_md5,
  p.proacl
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_proc p ON p.oid=t.tgfoid
WHERE n.nspname='public' AND c.relname='clientes' AND NOT t.tgisinternal ORDER BY t.tgname;
SELECT p.oid::regprocedure AS signature, pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='private' AND p.proname IN ('prevent_client_identity_duplicate','assign_and_validate_row_tenant','guard_customer_price_mode','pdv_indexar_cliente','client_name_key','client_phone_key','pdv_chaves_cliente','pdv_normalizar_termo')
ORDER BY p.oid::regprocedure::text;
-- pg_depend é apenas inventário parcial; SQL de PL/pgSQL e dinâmico pode omitir dependências.
SELECT p.oid::regprocedure AS function_name,d.deptype,pg_describe_object(d.refclassid,d.refobjid,d.refobjsubid) AS referenced_object
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_depend d ON d.classid='pg_proc'::regclass AND d.objid=p.oid
WHERE n.nspname='private' AND p.proname IN ('prevent_client_identity_duplicate','assign_and_validate_row_tenant','guard_customer_price_mode','pdv_indexar_cliente','client_name_key','client_phone_key','pdv_chaves_cliente','pdv_normalizar_termo')
ORDER BY p.oid::regprocedure::text,referenced_object;
SELECT n.nspname,c.relname,pg_get_userbyid(c.relowner) AS table_owner,c.relrowsecurity,c.relforcerowsecurity,c.relacl
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE (n.nspname,c.relname) IN (('public','clientes'),('public','enderecos_clientes'),('private','pdv_cliente_termos'));
SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies
WHERE (schemaname,tablename) IN (('public','clientes'),('public','enderecos_clientes'),('private','pdv_cliente_termos'))
ORDER BY schemaname,tablename,policyname;
SELECT conrelid::regclass AS tabela,conname,contype,convalidated,pg_get_constraintdef(oid,true) AS definicao
FROM pg_constraint WHERE conrelid IN (to_regclass('public.clientes'),to_regclass('public.enderecos_clientes'),to_regclass('private.pdv_cliente_termos'))
ORDER BY conrelid::regclass::text,conname;
SELECT schemaname,tablename,indexname,indexdef FROM pg_indexes
WHERE (schemaname,tablename) IN (('public','clientes'),('public','enderecos_clientes'),('private','pdv_cliente_termos')) ORDER BY schemaname,tablename,indexname;
SELECT r.rolname,r.rolcanlogin,r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolreplication,r.rolinherit
FROM pg_roles r WHERE r.rolname IN ('anjolav_api','authenticated','anjolav_acl_quarantine','anjolav_context_owner');
SELECT role.rolname AS concedida,member.rolname AS membro,m.admin_option
FROM pg_auth_members m JOIN pg_roles role ON role.oid=m.roleid JOIN pg_roles member ON member.oid=m.member
WHERE role.rolname IN ('anjolav_api','authenticated','anjolav_acl_quarantine','anjolav_context_owner')
   OR member.rolname IN ('anjolav_api','authenticated','anjolav_acl_quarantine','anjolav_context_owner');
ROLLBACK;
