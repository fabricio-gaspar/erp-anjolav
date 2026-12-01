\set ON_ERROR_STOP on
-- DEV ISOLADO: exclusivamente o SELECT por coluna para orders/search.
-- Antes, na mesma sessão: SET anjolav.pdv_acl_guard='DEV_ISOLADO_PDV_ACL';
-- Requer isolamento comprovado, backup e congelamento de DDL/ACL concorrente.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $target$
BEGIN
 IF (current_database()<>'anjolav_dev_proprio' AND current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$')
 OR current_setting('anjolav.pdv_acl_guard',true) IS DISTINCT FROM 'DEV_ISOLADO_PDV_ACL'
 OR current_setting('server_version_num')::integer / 10000<>17 THEN
  RAISE EXCEPTION 'Banco, marcador ou versão incorreta';
 END IF;
END $target$;
LOCK TABLE public.ordens_servico, public.clientes IN ACCESS SHARE MODE;
CREATE TEMP TABLE expected_context(sig text PRIMARY KEY, digest text, definer boolean) ON COMMIT DROP;
INSERT INTO expected_context VALUES
 ('private.admin_mfa_satisfied(uuid)','f8fd89367a9850a6951b349b1b176fec',true),
 ('private.can_access_area(text)','51c2b66924596bef78f881cd6e087172',true),
 ('private.current_tenant_id()','b89b7ae3e805d8a0df19c4c75f60c2de',true),
 ('private.has_any_module_access(text[])','1e7e54e6e31d05ea1bb45e9c07049cfd',true),
 ('private.is_platform_admin(uuid)','c342b17acbeee019a82eab52ee2113ac',true),
 ('private.is_tenant_admin(uuid)','355147c5fbf91d77052861b9e5475205',true),
 ('private.is_tenant_admin_member(uuid)','5b959d6ce6e39324ae99f8678c459690',true),
 ('private.is_tenant_member(uuid)','e6b02d9842d265883fe3f83861f958fb',true),
 ('public.get_my_security_context()','31fc39d704cc5500b588bf0938cd6449',true),
 ('public.get_my_tenant_context()','cf2e223366c016935f808a534e179799',true),
 ('auth.uid()','ea3b41bf29e2ad573067939329aa088e',false),
 ('auth.jwt()','20054548ba2003f61a6bcb472175700b',false),
 ('private.current_authenticator_assurance_level()','ac079341245725b781cce356ddff0fe9',false);
-- Manifesto integral das policies das sete tabelas de contexto. Inicia vazio;
-- revisão humana da semântica é obrigatória antes de preencher.
CREATE TEMP TABLE expected_context_policy
 (tablename text,policyname text,permissive text,roles text,cmd text,qual text,with_check text,
  PRIMARY KEY(tablename,policyname)) ON COMMIT DROP;
\ir 01-manifesto-contexto-revisado.sql
DO $preflight$
DECLARE a record; col text; extra bigint;
 wanted CONSTANT text[] := ARRAY['id','tenant_id','cliente_id','numero','created_at','status','status_logistica',
 'entrega_modalidade','data_retirada','data_previsao_entrega','data_entrega','valor_total','valor_pago',
 'status_pagamento','condicao_pagamento','origem'];
BEGIN
 -- Exige o owner efetivo sem superusuário, garantindo grantor e reversão exatos.
 IF NOT EXISTS (SELECT 1 FROM pg_roles r JOIN pg_class c ON c.relowner=r.oid
   WHERE c.oid='public.ordens_servico'::regclass AND r.rolname=current_user AND NOT r.rolsuper AND NOT r.rolbypassrls
    AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolreplication)
 OR EXISTS (SELECT 1 FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
    AND pg_has_role(current_user,r.oid,'MEMBER'))
 THEN RAISE EXCEPTION 'Executor não é owner efetivo restrito da tabela; não conceder'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_api' AND NOT rolcanlogin AND rolinherit
  AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication)
 OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_api_login' AND rolcanlogin AND NOT rolinherit
  AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication)
 OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated' AND NOT rolcanlogin
  AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication)
 OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_context_owner' AND NOT rolcanlogin
  AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication)
 THEN RAISE EXCEPTION 'Role de contexto/API divergente'; END IF;
 IF NOT pg_has_role('anjolav_api_login','anjolav_api','SET') OR NOT pg_has_role('anjolav_api','authenticated','USAGE')
 OR EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member WHERE r.rolname='anjolav_context_owner')
 OR EXISTS (SELECT 1 FROM pg_roles r WHERE NOT r.rolsuper AND r.rolname NOT IN ('anjolav_api','anjolav_api_login')
   AND pg_has_role(r.oid,(SELECT oid FROM pg_roles WHERE rolname='anjolav_api'),'MEMBER'))
 OR EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname NOT IN ('anjolav_api','anjolav_api_login','authenticated')
   AND (pg_has_role('anjolav_api',r.oid,'MEMBER') OR pg_has_role('anjolav_api_login',r.oid,'MEMBER')))
 THEN RAISE EXCEPTION 'Membership de API/contexto inesperada'; END IF;
 IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relowner=(SELECT oid FROM pg_roles WHERE rolname='anjolav_context_owner')
   AND n.nspname IN ('public','private','auth','app_auth','storage') AND c.relkind IN ('r','p','v','m','f'))
 THEN RAISE EXCEPTION 'Owner de contexto possui relação de negócio'; END IF;
 FOR a IN SELECT c.oid,c.relname,c.relowner,c.relrowsecurity,c.relkind FROM pg_class c
 JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('ordens_servico','clientes') LOOP
  IF a.relkind<>'r' OR NOT a.relrowsecurity OR pg_has_role('anjolav_api',a.relowner,'MEMBER')
    OR pg_has_role('anjolav_api_login',a.relowner,'MEMBER') OR pg_has_role('anjolav_context_owner',a.relowner,'MEMBER') THEN
   RAISE EXCEPTION 'RLS ou owner incompatível em %',a.relname; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname IN ('ordens_servico','clientes') AND c.relkind='r' AND c.relrowsecurity)<>2
 THEN RAISE EXCEPTION 'Tabelas ou RLS ausentes'; END IF;
 FOR a IN SELECT * FROM (VALUES ('tenant_memberships'),('tenants'),('platform_administrators'),
  ('tenant_security_settings'),('area_permissoes'),('funcionarios'),('modulo_permissoes')) v(relname) LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname=a.relname AND c.relkind='r' AND c.relrowsecurity
    AND NOT pg_has_role('anjolav_context_owner',c.relowner,'MEMBER')
    AND NOT pg_has_role('anjolav_api',c.relowner,'MEMBER')
    AND NOT pg_has_role('anjolav_api_login',c.relowner,'MEMBER')) THEN
   RAISE EXCEPTION 'Tabela de contexto ausente ou RLS/owner inseguro: %',a.relname;
  END IF;
 END LOOP;
 IF EXISTS (SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
  LEFT JOIN pg_roles r ON r.oid=a.grantee WHERE n.nspname IN ('public','private','auth')
   AND a.privilege_type='CREATE' AND a.grantee<>n.nspowner AND (a.grantee=0 OR NOT coalesce(r.rolsuper,false)))
 OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname IN ('public','private','auth')
   AND (has_schema_privilege('anjolav_api',n.oid,'CREATE') OR has_schema_privilege('anjolav_api_login',n.oid,'CREATE')
   OR has_schema_privilege('anjolav_context_owner',n.oid,'CREATE') OR NOT has_schema_privilege('anjolav_api',n.oid,'USAGE')))
 OR (SELECT count(*) FROM pg_namespace WHERE nspname IN ('public','private','auth'))<>3 THEN
  RAISE EXCEPTION 'CREATE/USAGE em schemas inseguro'; END IF;
 IF EXISTS (SELECT 1 FROM expected_context e LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.sig)
  WHERE p.oid IS NULL OR p.prosecdef IS DISTINCT FROM e.definer OR md5(pg_get_functiondef(p.oid)) IS DISTINCT FROM e.digest
  OR (e.definer AND pg_get_userbyid(p.proowner) IS DISTINCT FROM 'anjolav_context_owner')
  OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) q
   WHERE q.grantee=0 AND q.privilege_type='EXECUTE')) THEN
  RAISE EXCEPTION 'Definições, owner ou EXECUTE PUBLIC de contexto divergentes'; END IF;
 -- A fotografia por si só não garante semântica segura; revisão humana prévia é obrigatória.
 IF EXISTS (SELECT 1 FROM unnest(ARRAY['tenant_memberships','tenants','platform_administrators',
  'tenant_security_settings','area_permissoes','funcionarios','modulo_permissoes']) t(name)
  WHERE NOT EXISTS (SELECT 1 FROM expected_context_policy e WHERE e.tablename=t.name)) THEN
  RAISE EXCEPTION 'Manifesto de policies do contexto incompleto'; END IF;
 SELECT count(*) INTO extra FROM (
  (SELECT tablename::text,policyname::text,permissive::text,roles::text,cmd::text,qual,with_check
   FROM pg_policies WHERE schemaname='public' AND tablename IN ('tenant_memberships','tenants',
    'platform_administrators','tenant_security_settings','area_permissoes','funcionarios','modulo_permissoes')
   EXCEPT SELECT * FROM expected_context_policy)
  UNION ALL
  (SELECT * FROM expected_context_policy EXCEPT SELECT tablename::text,policyname::text,permissive::text,
   roles::text,cmd::text,qual,with_check FROM pg_policies WHERE schemaname='public' AND tablename IN
    ('tenant_memberships','tenants','platform_administrators','tenant_security_settings',
     'area_permissoes','funcionarios','modulo_permissoes'))
 ) delta;
 IF extra<>0 THEN RAISE EXCEPTION 'Policies do contexto divergentes (%)',extra; END IF;
 IF NOT has_function_privilege('anjolav_api','auth.uid()','EXECUTE')
 OR NOT has_function_privilege('anjolav_api','private.current_tenant_id()','EXECUTE')
 OR NOT has_function_privilege('anjolav_api','private.has_any_module_access(text[])','EXECUTE')
 OR NOT has_function_privilege('anjolav_api','private.can_access_area(text)','EXECUTE') THEN
  RAISE EXCEPTION 'EXECUTE de contexto ausente'; END IF;
 -- A única policy SELECT aplicável ao papel API em cada tabela deve ser a da origem revisada.
 FOR a IN SELECT * FROM (VALUES ('ordens_servico','c3e143f61a46c3d5db5d5efa10d6cbda'),
  ('clientes','08202d9a435d235d3a55b153657ead49')) v(relname,expected_hash) LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
    WHERE c.oid=format('public.%I',a.relname)::regclass AND p.polname='tenant_select'
     AND p.polcmd='r' AND p.polpermissive AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='authenticated')]::oid[]
     AND md5(coalesce(pg_get_expr(p.polqual,p.polrelid),'<NULL>'))=a.expected_hash)
  OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=format('public.%I',a.relname)::regclass
    AND p.polcmd IN ('r','*') AND EXISTS (SELECT 1 FROM unnest(p.polroles) role_oid(id)
      WHERE CASE WHEN role_oid.id=0 THEN true ELSE pg_has_role('anjolav_api',role_oid.id,'USAGE') END)
    AND NOT (p.polname='tenant_select' AND p.polcmd='r' AND p.polpermissive
      AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='authenticated')]::oid[]
      AND md5(coalesce(pg_get_expr(p.polqual,p.polrelid),'<NULL>'))=a.expected_hash)) THEN
   RAISE EXCEPTION 'Policy SELECT aplicável inesperada em %',a.relname;
  END IF;
 END LOOP;
 FOREACH col IN ARRAY ARRAY['id','tenant_id','razao_social','nome_fantasia','telefone','classificacao'] LOOP
  IF NOT has_column_privilege('anjolav_api','public.clientes',col,'SELECT') THEN
   RAISE EXCEPTION 'SELECT prévio de cliente ausente: %',col; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_attribute WHERE attrelid='public.ordens_servico'::regclass AND attnum>0
   AND NOT attisdropped AND attname=ANY(wanted))<>cardinality(wanted) THEN RAISE EXCEPTION 'Coluna de ROL ausente'; END IF;
 IF has_table_privilege('anjolav_api','public.ordens_servico','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
 OR has_any_column_privilege('anjolav_api','public.ordens_servico','SELECT,INSERT,UPDATE,REFERENCES') THEN
  RAISE EXCEPTION 'ACL já existente na API impede reconciliação/reversão exata'; END IF;
END $preflight$;
GRANT SELECT (id,tenant_id,cliente_id,numero,created_at,status,status_logistica,entrega_modalidade,
 data_retirada,data_previsao_entrega,data_entrega,valor_total,valor_pago,status_pagamento,condicao_pagamento,origem)
 ON public.ordens_servico TO anjolav_api;
DO $postflight$
BEGIN
 IF (SELECT count(*) FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) acl
  WHERE a.attrelid='public.ordens_servico'::regclass AND a.attnum>0 AND NOT a.attisdropped
   AND acl.grantee=(SELECT oid FROM pg_roles WHERE rolname='anjolav_api')
   AND acl.grantor=(SELECT oid FROM pg_roles WHERE rolname=current_user)
   AND acl.privilege_type='SELECT' AND NOT acl.is_grantable)<>16 THEN
  RAISE EXCEPTION 'Grantor/ACL pós-grant inesperado; rollback'; END IF;
END $postflight$;
COMMIT;
