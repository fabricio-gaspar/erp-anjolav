\set ON_ERROR_STOP on
-- Somente leitura de catálogos; não inspeciona linhas de negócio.
-- Usar somente no cluster isolado, após revisar o alvo e as etapas anteriores.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '15s';
DO $guard$
BEGIN
  IF current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$'
     OR current_setting('anjolav.acl_clone_guard', true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO' THEN
    RAISE EXCEPTION 'Banco ou marcador de clone incorreto';
  END IF;
END
$guard$;

SELECT current_database() AS banco, current_user AS operador,
       c.relname, c.relrowsecurity, c.relforcerowsecurity,
       pg_get_userbyid(c.relowner) AS owner,
       has_table_privilege('anjolav_api', c.oid, 'SELECT') AS api_select_tabela,
       has_table_privilege('anjolav_api', c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE') AS api_alguma_escrita_tabela,
       has_any_column_privilege('anjolav_api', c.oid, 'INSERT,UPDATE') AS api_alguma_escrita_coluna
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'produtos' AND c.relkind IN ('r','p');

SELECT a.attname, a.attacl,
       has_column_privilege('anjolav_api', c.oid, a.attnum, 'SELECT') AS api_select
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
WHERE n.nspname = 'public' AND c.relname = 'produtos' ORDER BY a.attnum;

SELECT policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname = 'public' AND tablename = 'produtos' ORDER BY policyname;

SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS args,
       pg_get_userbyid(p.proowner) AS owner, r.rolsuper, r.rolbypassrls, p.prosecdef,
       has_function_privilege('anjolav_api', p.oid, 'EXECUTE') AS api_execute,
       md5(pg_get_functiondef(p.oid)) AS definition_md5, p.proconfig
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_roles r ON r.oid = p.proowner
WHERE p.oid IN (to_regprocedure('auth.uid()'), to_regprocedure('private.current_tenant_id()'),
  to_regprocedure('private.can_access_area(text)'), to_regprocedure('private.has_any_module_access(text[])'))
ORDER BY n.nspname, p.proname;
COMMIT;
