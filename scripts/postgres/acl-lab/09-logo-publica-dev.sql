\set ON_ERROR_STOP on
-- CANDIDATO DEV: clone sintético ou DEV próprio, sem alterar policies legadas.
-- Não executado. Não usar em MAIN ou sem auditoria do alvo e das dependências.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$
DECLARE target oid := to_regclass('public.configuracoes_gerais');
BEGIN
  IF (current_database()<>'anjolav_dev_proprio' AND current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$')
    OR current_setting('anjolav.acl_clone_guard',true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO'
    OR current_setting('server_version_num')::int / 10000<>17 THEN RAISE EXCEPTION 'Alvo DEV ou marcador inválido'; END IF;
  IF target IS NULL OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid=target AND c.relrowsecurity
      AND NOT pg_has_role('anjolav_api',c.relowner,'MEMBER'))
    OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_api' AND NOT rolcanlogin
      AND NOT (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication))
    OR EXISTS (SELECT 1 FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls) AND pg_has_role('anjolav_api',r.oid,'MEMBER'))
    OR has_table_privilege('anjolav_api',target,'SELECT')
    OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=target AND a.attnum>0 AND NOT a.attisdropped
      AND a.attname NOT IN ('tenant_id','logo_url') AND has_column_privilege('anjolav_api',target,a.attnum,'SELECT'))
    OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid=target AND polname='anjolav_public_logo_tenant_guard') THEN
    RAISE EXCEPTION 'RLS, owner ou ACL de configuração incompatíveis';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname='anjolav_context_owner'
      AND NOT (r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication))
    OR EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member
      WHERE r.rolname='anjolav_context_owner')
    OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE r.rolname='anjolav_context_owner' AND n.nspname IN ('public','private','auth','app_auth','storage')
        AND c.relkind IN ('r','p','v','m','f')) THEN RAISE EXCEPTION 'Owner de contexto incompatível'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=target AND p.polpermissive AND p.polcmd IN ('r','*')
    AND EXISTS (SELECT 1 FROM unnest(p.polroles) role_oid(id)
      WHERE CASE WHEN role_oid.id=0 THEN true ELSE pg_has_role('anjolav_api',role_oid.id,'USAGE') END)) THEN
    RAISE EXCEPTION 'Policy permissiva de leitura não encontrada';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES
      ('auth.uid()','ea3b41bf29e2ad573067939329aa088e',false),
      ('private.current_tenant_id()','b89b7ae3e805d8a0df19c4c75f60c2de',true)
    ) e(sig,digest,definer) LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.sig)
    WHERE p.oid IS NULL OR p.prosecdef IS DISTINCT FROM e.definer
      OR md5(pg_get_functiondef(p.oid)) IS DISTINCT FROM e.digest
      OR (e.definer AND pg_get_userbyid(p.proowner) IS DISTINCT FROM 'anjolav_context_owner')
      OR NOT has_function_privilege('anjolav_api',p.oid,'EXECUTE')
      OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0)) THEN
    RAISE EXCEPTION 'Funções de contexto divergentes';
  END IF;
END $guard$;
CREATE POLICY anjolav_public_logo_tenant_guard ON public.configuracoes_gerais AS RESTRICTIVE
  FOR SELECT TO anjolav_api USING (auth.uid() IS NOT NULL AND tenant_id=private.current_tenant_id());
GRANT SELECT (tenant_id,logo_url) ON public.configuracoes_gerais TO anjolav_api;
COMMIT;
