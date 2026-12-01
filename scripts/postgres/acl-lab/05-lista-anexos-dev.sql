\set ON_ERROR_STOP on
-- RASCUNHO DE LABORATÓRIO. NÃO APLICADO NEM TESTADO.
-- Somente clone ACL isolado depois das etapas 01-04. Nunca usar em MAIN/VPS.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $preflight$
DECLARE api_oid oid; auth_oid oid; attachment_oid oid; scope_oid oid; lock_oid oid;
BEGIN
  IF current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$'
     OR current_setting('anjolav.acl_clone_guard', true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO' THEN
    RAISE EXCEPTION 'Banco ou marcador de clone incorreto';
  END IF;
  SELECT oid INTO api_oid FROM pg_roles WHERE rolname = 'anjolav_api' AND NOT rolsuper AND NOT rolbypassrls
    AND NOT rolcanlogin AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication;
  SELECT oid INTO auth_oid FROM pg_roles WHERE rolname = 'authenticated';
  SELECT oid INTO attachment_oid FROM pg_class WHERE oid = to_regclass('public.ordem_anexos') AND relkind = 'r' AND relrowsecurity;
  scope_oid := to_regprocedure('private.order_attachment_access(text)');
  lock_oid := to_regprocedure('private.anjolav_lock_authorized_file(text,text,uuid)');
  IF api_oid IS NULL OR auth_oid IS NULL OR attachment_oid IS NULL OR scope_oid IS NULL OR lock_oid IS NULL
     OR NOT pg_has_role(api_oid, auth_oid, 'USAGE')
     OR EXISTS (SELECT 1 FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls) AND pg_has_role(api_oid, r.oid, 'MEMBER'))
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = attachment_oid AND c.relowner = api_oid)
     OR has_table_privilege(api_oid, attachment_oid, 'SELECT')
     OR has_table_privilege(api_oid, attachment_oid, 'INSERT')
     OR has_table_privilege(api_oid, attachment_oid, 'UPDATE')
     OR has_table_privilege(api_oid, attachment_oid, 'DELETE')
     OR has_any_column_privilege(api_oid, attachment_oid, 'UPDATE') THEN
    RAISE EXCEPTION 'RLS ou privilégios do papel API não correspondem ao clone esperado';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
      WHERE p.oid = scope_oid AND p.prosecdef AND r.rolname = 'anjolav_file_scope_owner'
        AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcanlogin
        AND md5(pg_get_functiondef(p.oid)) = '36c184af46367d02858e97c6143782b2')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
      WHERE p.oid = lock_oid AND p.prosecdef AND r.rolname = 'anjolav_file_lock_owner'
        AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcanlogin)
     OR NOT has_function_privilege(api_oid, scope_oid, 'EXECUTE')
     OR NOT has_function_privilege(api_oid, lock_oid, 'EXECUTE')
     OR has_function_privilege('public', scope_oid, 'EXECUTE')
     OR has_function_privilege('public', lock_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Autorização ou bloqueio dos anexos ausentes ou inseguros';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = attachment_oid AND p.polcmd = 'r'
      AND p.polpermissive AND (auth_oid = ANY(p.polroles) OR api_oid = ANY(p.polroles))
      AND pg_get_expr(p.polqual, p.polrelid) LIKE '%order_attachment_access%'
      AND pg_get_expr(p.polqual, p.polrelid) LIKE '%current_tenant_id%')
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = attachment_oid AND p.polname = 'anjolav_api_order_attachments_guard') THEN
    RAISE EXCEPTION 'Policy de leitura ausente ou guarda já existente';
  END IF;
END
$preflight$;

-- A policy restritiva também limita a API se existir outra policy permissiva.
CREATE POLICY anjolav_api_order_attachments_guard ON public.ordem_anexos AS RESTRICTIVE
  FOR SELECT TO anjolav_api
  USING (auth.uid() IS NOT NULL AND tenant_id = (SELECT private.current_tenant_id())
    AND private.order_attachment_access(object_path));
GRANT SELECT (id, tenant_id, ordem_servico_id, categoria, nome_arquivo, descricao,
  object_path, content_type, size_bytes, created_at) ON public.ordem_anexos TO anjolav_api;
COMMIT;
