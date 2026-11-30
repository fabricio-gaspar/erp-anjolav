\set ON_ERROR_STOP on
-- DESENVOLVIMENTO ISOLADO APENAS. PROPOSTA NÃO EXECUTADA OU TESTADA.
-- Pré-requisito: 01-quarentena-177.sql concluído no mesmo clone isolado.
-- Em psql: SET anjolav.acl_clone_guard = 'CLONE_ISOLADO_SEM_PRODUCAO';
-- A prova do isolamento físico e backup é responsabilidade do operador.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog;
SET LOCAL standard_conforming_strings = on;

CREATE TEMP TABLE expected_function
  (schema_name text, function_name text, args text, definition_md5 text, is_definer boolean,
   PRIMARY KEY(schema_name,function_name,args)) ON COMMIT DROP;
INSERT INTO expected_function VALUES
  ('private','admin_mfa_satisfied','_tenant_id uuid','f8fd89367a9850a6951b349b1b176fec',true),
  ('private','can_access_area','_area text','51c2b66924596bef78f881cd6e087172',true),
  ('private','current_tenant_id','','b89b7ae3e805d8a0df19c4c75f60c2de',true),
  ('private','has_any_module_access','_modules text[]','1e7e54e6e31d05ea1bb45e9c07049cfd',true),
  ('private','is_platform_admin','_user_id uuid','c342b17acbeee019a82eab52ee2113ac',true),
  ('private','is_tenant_admin','_tenant_id uuid','355147c5fbf91d77052861b9e5475205',true),
  ('private','is_tenant_admin_member','_tenant_id uuid','5b959d6ce6e39324ae99f8678c459690',true),
  ('private','is_tenant_member','_tenant_id uuid','e6b02d9842d265883fe3f83861f958fb',true),
  ('public','get_my_security_context','','31fc39d704cc5500b588bf0938cd6449',true),
  ('public','get_my_tenant_context','','cf2e223366c016935f808a534e179799',true),
  ('auth','jwt','','20054548ba2003f61a6bcb472175700b',false),
  ('auth','uid','','ea3b41bf29e2ad573067939329aa088e',false),
  ('private','current_authenticator_assurance_level','','ac079341245725b781cce356ddff0fe9',false),
  ('private','pdv_normalizar_termo','valor text','867973da3897bd531fdfb4553055a0ac',false),
  ('public','buscar_clientes_pdv','_empresa uuid, _area text, _termo text','8b7635e23d7a0600fcf0499d1ede9d44',false);

CREATE TEMP TABLE expected_policy
 (schema_name text, table_name text, policy_name text, command text, permissive boolean,
  qual text, with_check text, PRIMARY KEY(schema_name,table_name,policy_name)) ON COMMIT DROP;
INSERT INTO expected_policy VALUES
  ('private','pdv_cliente_termos','pdv_ler_termo_do_cliente','r',true,'(( SELECT c.id
   FROM public.clientes c
  WHERE ((c.id = pdv_cliente_termos.cliente_id) AND (c.tenant_id = pdv_cliente_termos.tenant_id) AND c.ativo)) IS NOT NULL)',NULL),
  ('public','clientes','tenant_delete','d',true,'((tenant_id = ( SELECT private.current_tenant_id() AS current_tenant_id)) AND ( SELECT private.has_any_module_access(''{clientes,ordens,agenda,faturamento,caixa,dashboard,relatorios}''::text[]) AS has_any_module_access) AND private.can_access_area(classificacao))',NULL),
  ('public','clientes','tenant_insert','a',true,NULL,'((tenant_id = ( SELECT private.current_tenant_id() AS current_tenant_id)) AND ( SELECT private.has_any_module_access(''{clientes,ordens,agenda,faturamento,caixa,dashboard,relatorios}''::text[]) AS has_any_module_access) AND private.can_access_area(classificacao))'),
  ('public','clientes','tenant_select','r',true,'((tenant_id = ( SELECT private.current_tenant_id() AS current_tenant_id)) AND ( SELECT private.has_any_module_access(''{clientes,ordens,agenda,faturamento,caixa,dashboard,relatorios}''::text[]) AS has_any_module_access) AND private.can_access_area(classificacao))',NULL),
  ('public','clientes','tenant_update','w',true,'((tenant_id = ( SELECT private.current_tenant_id() AS current_tenant_id)) AND ( SELECT private.has_any_module_access(''{clientes,ordens,agenda,faturamento,caixa,dashboard,relatorios}''::text[]) AS has_any_module_access) AND private.can_access_area(classificacao))','((tenant_id = ( SELECT private.current_tenant_id() AS current_tenant_id)) AND ( SELECT private.has_any_module_access(''{clientes,ordens,agenda,faturamento,caixa,dashboard,relatorios}''::text[]) AS has_any_module_access) AND private.can_access_area(classificacao))'),
  ('public','funcionarios','employee_self_read','r',true,'((tenant_id = ( SELECT private.current_tenant_id() AS current_tenant_id)) AND (user_id = ( SELECT auth.uid() AS uid)))',NULL),
  ('public','funcionarios','tenant_admin_manage','*',true,'private.is_tenant_admin(tenant_id)','((tenant_id = private.current_tenant_id()) AND private.is_tenant_admin(tenant_id))');

DO $guard$
DECLARE bad bigint; rel record;
BEGIN
  IF current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$'
     OR current_setting('anjolav.acl_clone_guard',true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO' THEN
    RAISE EXCEPTION 'Banco ou marcador incorreto';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_context_owner') THEN
    RAISE EXCEPTION 'Papel de contexto já existe: revisão obrigatória';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_acl_quarantine'
      AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcanlogin AND NOT rolcreaterole AND NOT rolcreatedb)
     OR EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member
                WHERE r.rolname='anjolav_acl_quarantine') THEN
    RAISE EXCEPTION 'Owner de quarentena ausente ou inseguro';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_api'
      AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcanlogin AND NOT rolcreaterole AND NOT rolcreatedb AND rolinherit)
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated'
      AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcanlogin AND NOT rolcreaterole AND NOT rolcreatedb)
     OR NOT pg_has_role('anjolav_api','authenticated','USAGE') THEN
    RAISE EXCEPTION 'Papéis da API ausentes, inseguros ou sem herança esperada';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls)
             AND pg_has_role('anjolav_api',r.oid,'MEMBER')) THEN
    RAISE EXCEPTION 'API tem vínculo com papel privilegiado';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
       WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef
         AND (pg_get_userbyid(p.proowner)<>'anjolav_acl_quarantine'
          OR EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
                     WHERE a.grantee<>p.proowner)))
     OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
         WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef)<>177 THEN
    RAISE EXCEPTION 'As 177 funções não estão exclusivamente em quarentena';
  END IF;
  SELECT count(*) INTO bad FROM expected_function e
  LEFT JOIN pg_namespace n ON n.nspname=e.schema_name
  LEFT JOIN pg_proc p ON p.pronamespace=n.oid AND p.proname=e.function_name
       AND pg_get_function_identity_arguments(p.oid)=e.args AND p.prokind='f'
  WHERE p.oid IS NULL OR p.prosecdef IS DISTINCT FROM e.is_definer
     OR md5(pg_get_functiondef(p.oid)) IS DISTINCT FROM e.definition_md5;
  IF bad<>0 THEN RAISE EXCEPTION 'Função essencial ausente ou divergente (%)',bad; END IF;

  -- Policies de acesso da API precisam ser exatamente as revisadas na origem.
  SELECT count(*) INTO bad FROM (
    (SELECT n.nspname::text,c.relname::text,p.polname::text,p.polcmd::text,p.polpermissive,
            pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid)
     FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
     JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE (n.nspname,c.relname) IN (('public','clientes'),('public','funcionarios'),('private','pdv_cliente_termos'))
       AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='authenticated')]::oid[]
     EXCEPT SELECT * FROM expected_policy)
    UNION ALL
    (SELECT * FROM expected_policy EXCEPT
     SELECT n.nspname::text,c.relname::text,p.polname::text,p.polcmd::text,p.polpermissive,
            pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid)
     FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
     JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE (n.nspname,c.relname) IN (('public','clientes'),('public','funcionarios'),('private','pdv_cliente_termos'))
       AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='authenticated')]::oid[])
  ) changes;
  IF bad<>0 OR EXISTS (SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
       JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE (n.nspname,c.relname) IN (('public','clientes'),('public','funcionarios'),('private','pdv_cliente_termos'))
         AND p.polroles<>ARRAY[(SELECT oid FROM pg_roles WHERE rolname='authenticated')]::oid[]) THEN
    RAISE EXCEPTION 'Policies de clientes/funcionários divergentes';
  END IF;
  FOR rel IN SELECT * FROM (VALUES
    ('public','tenant_memberships'),('public','tenants'),('public','area_permissoes'),
    ('public','modulo_permissoes'),('public','funcionarios'),('public','tenant_security_settings'),
    ('public','platform_administrators'),('public','clientes'),('private','pdv_cliente_termos')) t(s,n)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname=rel.s AND c.relname=rel.n AND c.relkind='r' AND c.relrowsecurity
         AND NOT pg_has_role('anjolav_api',c.relowner,'USAGE')) THEN
      RAISE EXCEPTION 'Tabela ausente, sem RLS ou proprietária da API: %.%',rel.s,rel.n;
    END IF;
  END LOOP;
  -- Policies PUBLIC na autorização poderiam ampliar/impedir o novo owner.
  IF EXISTS (SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname IN
      ('tenant_memberships','tenants','area_permissoes','modulo_permissoes','funcionarios',
       'tenant_security_settings','platform_administrators') AND 0=ANY(p.polroles)) THEN
    RAISE EXCEPTION 'Policy PUBLIC em tabela de autorização requer revisão';
  END IF;
  -- Sem CREATE em schemas do search_path para papéis não confiáveis.
  IF EXISTS (SELECT 1 FROM pg_namespace n
       CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) a
       LEFT JOIN pg_roles r ON r.oid=a.grantee
       WHERE n.nspname IN ('public','private','auth') AND a.privilege_type='CREATE'
         AND a.grantee<>n.nspowner AND (a.grantee=0 OR NOT COALESCE(r.rolsuper,false)))
     OR EXISTS (SELECT 1 FROM pg_namespace n
       WHERE n.nspname IN ('public','private','auth') AND has_schema_privilege('anjolav_api',n.oid,'CREATE')) THEN
    RAISE EXCEPTION 'CREATE em schema de resolução exige revisão';
  END IF;

  -- A API não deve herdar privilégios em outras tabelas de domínio.
  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname IN ('public','private','auth','storage')
      AND c.relkind IN ('r','p','v','m','f')
      AND (n.nspname,c.relname) NOT IN
        (('public','clientes'),('public','funcionarios'),('private','pdv_cliente_termos'))
      AND (has_table_privilege('anjolav_api',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        OR has_any_column_privilege('anjolav_api',c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))
  ) THEN
    RAISE EXCEPTION 'API possui acesso a tabela fora do escopo; reconciliar antes';
  END IF;

  -- A fundação auth deve existir e já autorizar as operações de sessão/login.
  IF to_regclass('app_auth.accounts') IS NULL OR to_regclass('app_auth.refresh_tokens') IS NULL
     OR to_regclass('app_auth.mfa_totp_factors') IS NULL OR to_regclass('app_auth.mfa_challenges') IS NULL
     OR to_regclass('app_auth.login_events') IS NULL
     OR NOT has_schema_privilege('anjolav_api','app_auth','USAGE')
     OR NOT has_table_privilege('anjolav_api','app_auth.accounts','SELECT')
     OR NOT has_table_privilege('anjolav_api','app_auth.accounts','UPDATE')
     OR NOT has_table_privilege('anjolav_api','app_auth.refresh_tokens','SELECT')
     OR NOT has_table_privilege('anjolav_api','app_auth.refresh_tokens','INSERT')
     OR NOT has_table_privilege('anjolav_api','app_auth.refresh_tokens','UPDATE')
     OR NOT has_table_privilege('anjolav_api','app_auth.mfa_totp_factors','SELECT')
     OR NOT has_table_privilege('anjolav_api','app_auth.mfa_totp_factors','INSERT')
     OR NOT has_table_privilege('anjolav_api','app_auth.mfa_totp_factors','UPDATE')
     OR NOT has_table_privilege('anjolav_api','app_auth.mfa_challenges','SELECT')
     OR NOT has_table_privilege('anjolav_api','app_auth.mfa_challenges','INSERT')
     OR NOT has_table_privilege('anjolav_api','app_auth.mfa_challenges','UPDATE')
     OR NOT has_table_privilege('anjolav_api','app_auth.login_events','INSERT') THEN
    RAISE EXCEPTION 'Fundação app_auth incompleta: não concedida por este arquivo';
  END IF;
END
$guard$;

CREATE ROLE anjolav_context_owner NOLOGIN NOSUPERUSER NOBYPASSRLS
  NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
GRANT USAGE ON SCHEMA public, private, auth TO anjolav_context_owner;
-- Temporário para transferência das 10 funções, revogado ainda na transação.
GRANT CREATE ON SCHEMA public, private TO anjolav_context_owner;
DO $move$
DECLARE f record;
BEGIN
  FOR f IN SELECT schema_name,function_name,args FROM expected_function WHERE is_definer LOOP
    EXECUTE format('ALTER FUNCTION %I.%I(%s) OWNER TO %I',
                   f.schema_name,f.function_name,f.args,'anjolav_context_owner');
  END LOOP;
END
$move$;
REVOKE CREATE ON SCHEMA public, private FROM anjolav_context_owner;

-- Dependências de autenticação; isolar invokers do default EXECUTE PUBLIC.
-- ACLs específicas pré-existentes serão checadas abaixo antes da concessão.
DO $invoker_acl$
DECLARE f record;
BEGIN
 FOR f IN SELECT p.oid,n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) AS args,p.proowner,p.proacl
   FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN expected_function e
     ON n.nspname=e.schema_name AND p.proname=e.function_name
       AND pg_get_function_identity_arguments(p.oid)=e.args WHERE NOT e.is_definer
 LOOP
   IF EXISTS (SELECT 1 FROM aclexplode(COALESCE(f.proacl,acldefault('f',f.proowner))) a
              WHERE a.grantee<>0 AND a.grantee<>f.proowner) THEN
     RAISE EXCEPTION 'ACL específica em invoker %.%: revisão necessária', f.nspname, f.proname;
   END IF;
   EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM PUBLIC',f.nspname,f.proname,f.args);
 END LOOP;
END
$invoker_acl$;
GRANT EXECUTE ON FUNCTION auth.uid(), auth.jwt() TO anjolav_context_owner;
GRANT EXECUTE ON FUNCTION private.current_authenticator_assurance_level() TO anjolav_context_owner;

-- Acesso mínimo em colunas para as dez funções (nenhum grant de escrita).
GRANT SELECT (tenant_id,user_id,enabled,is_active,role) ON public.tenant_memberships TO anjolav_context_owner;
GRANT SELECT (id,status,nome,slug) ON public.tenants TO anjolav_context_owner;
GRANT SELECT (user_id,active) ON public.platform_administrators TO anjolav_context_owner;
GRANT SELECT (tenant_id,require_mfa_for_admins,updated_at) ON public.tenant_security_settings TO anjolav_context_owner;
GRANT SELECT (user_id,tenant_id,area) ON public.area_permissoes TO anjolav_context_owner;
GRANT SELECT (id,user_id,tenant_id,ativo) ON public.funcionarios TO anjolav_context_owner;
GRANT SELECT (funcionario_id,tenant_id,tem_acesso,modulo_key) ON public.modulo_permissoes TO anjolav_context_owner;

-- RLS dedicada, sempre atrelada ao actor; não é política TO PUBLIC.
CREATE POLICY anjolav_ctx_memberships ON public.tenant_memberships FOR SELECT TO anjolav_context_owner
 USING (user_id=(SELECT auth.uid()));
CREATE POLICY anjolav_ctx_tenants ON public.tenants FOR SELECT TO anjolav_context_owner
 USING (EXISTS (SELECT 1 FROM public.tenant_memberships m
   WHERE m.tenant_id=tenants.id AND m.user_id=(SELECT auth.uid())));
CREATE POLICY anjolav_ctx_platform ON public.platform_administrators FOR SELECT TO anjolav_context_owner
 USING (user_id=(SELECT auth.uid()));
CREATE POLICY anjolav_ctx_security ON public.tenant_security_settings FOR SELECT TO anjolav_context_owner
 USING (EXISTS (SELECT 1 FROM public.tenant_memberships m
   WHERE m.tenant_id=tenant_security_settings.tenant_id AND m.user_id=(SELECT auth.uid())));
CREATE POLICY anjolav_ctx_areas ON public.area_permissoes FOR SELECT TO anjolav_context_owner
 USING (user_id=(SELECT auth.uid()));
CREATE POLICY anjolav_ctx_employees ON public.funcionarios FOR SELECT TO anjolav_context_owner
 USING (user_id=(SELECT auth.uid()));
CREATE POLICY anjolav_ctx_modules ON public.modulo_permissoes FOR SELECT TO anjolav_context_owner
 USING (EXISTS (SELECT 1 FROM public.funcionarios f WHERE f.id=modulo_permissoes.funcionario_id
   AND f.tenant_id=modulo_permissoes.tenant_id AND f.user_id=(SELECT auth.uid())));

-- Somente chamadas diretas da API e suas policies de SELECT; demais funções
-- privilegiadas continuam sem EXECUTE para a API.
GRANT USAGE ON SCHEMA auth, public, private TO anjolav_api;
GRANT EXECUTE ON FUNCTION auth.uid() TO anjolav_api;
GRANT EXECUTE ON FUNCTION public.get_my_tenant_context(), public.get_my_security_context() TO anjolav_api;
GRANT EXECUTE ON FUNCTION public.buscar_clientes_pdv(uuid,text,text) TO anjolav_api;
GRANT EXECUTE ON FUNCTION private.pdv_normalizar_termo(text), private.current_tenant_id(),
  private.has_any_module_access(text[]), private.can_access_area(text), private.is_tenant_admin(uuid) TO anjolav_api;

-- Substitui o SELECT de tabela inteira da fundação por colunas do perfil.
REVOKE SELECT ON public.funcionarios FROM anjolav_api;
GRANT SELECT (id,nome,cargo,email,avatar_url,departamento,user_id,ativo,tenant_id)
 ON public.funcionarios TO anjolav_api;
GRANT SELECT (id,razao_social,nome_fantasia,cpf_cnpj,telefone,email,tenant_id,ativo,classificacao)
 ON public.clientes TO anjolav_api;
GRANT SELECT (cliente_id,tenant_id,area,chave) ON private.pdv_cliente_termos TO anjolav_api;

DO $post$
DECLARE rel record; bad bigint;
BEGIN
 IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member
            WHERE r.rolname IN ('anjolav_context_owner','anjolav_acl_quarantine')) THEN
   RAISE EXCEPTION 'Owner possui membership indesejado';
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_context_owner'
    AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb OR rolreplication)) THEN
   RAISE EXCEPTION 'Owner de contexto inseguro';
 END IF;
 IF EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname IN ('public','private','auth')
            AND has_schema_privilege('anjolav_context_owner',n.oid,'CREATE')) THEN
   RAISE EXCEPTION 'Owner de contexto tem CREATE em schema';
 END IF;
 -- O owner novo só pode ler as sete tabelas auxiliares e jamais escrevê-las.
 IF EXISTS (
   SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname IN ('public','private','auth','storage','app_auth')
     AND c.relkind IN ('r','p','v','m','f') AND (
       has_table_privilege('anjolav_context_owner',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
       OR has_any_column_privilege('anjolav_context_owner',c.oid,'INSERT,UPDATE,REFERENCES')
       OR ((n.nspname,c.relname) NOT IN
         (('public','tenant_memberships'),('public','tenants'),('public','platform_administrators'),
          ('public','tenant_security_settings'),('public','area_permissoes'),
          ('public','funcionarios'),('public','modulo_permissoes'))
         AND (has_table_privilege('anjolav_context_owner',c.oid,'SELECT')
              OR has_any_column_privilege('anjolav_context_owner',c.oid,'SELECT')))
     )
 ) THEN
   RAISE EXCEPTION 'Owner de contexto herdou privilégio fora do escopo';
 END IF;
 FOR rel IN SELECT * FROM (VALUES
   ('tenant_memberships',ARRAY['tenant_id','user_id','enabled','is_active','role']),
   ('tenants',ARRAY['id','status','nome','slug']),
   ('platform_administrators',ARRAY['user_id','active']),
   ('tenant_security_settings',ARRAY['tenant_id','require_mfa_for_admins','updated_at']),
   ('area_permissoes',ARRAY['user_id','tenant_id','area']),
   ('funcionarios',ARRAY['id','user_id','tenant_id','ativo']),
   ('modulo_permissoes',ARRAY['funcionario_id','tenant_id','tem_acesso','modulo_key'])
 ) t(n,allowed)
 LOOP
   IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
      WHERE n.nspname='public' AND c.relname=rel.n AND NOT (a.attname=ANY(rel.allowed))
        AND has_column_privilege('anjolav_context_owner',c.oid,a.attnum,'SELECT')) THEN
     RAISE EXCEPTION 'Owner de contexto herdou SELECT excessivo em public.%',rel.n;
   END IF;
 END LOOP;
 SELECT count(*) INTO bad FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef
   AND pg_get_userbyid(p.proowner)='anjolav_acl_quarantine';
 IF bad<>167 THEN RAISE EXCEPTION 'Esperadas 167 funções ainda em quarentena; encontrou %',bad; END IF;
 SELECT count(*) INTO bad FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef
   AND pg_get_userbyid(p.proowner)='anjolav_context_owner';
 IF bad<>10 THEN RAISE EXCEPTION 'Esperadas 10 funções de contexto; encontrou %',bad; END IF;
 IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef
      AND EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
                  WHERE a.grantee=0)) THEN
    RAISE EXCEPTION 'EXECUTE PUBLIC remanescente';
 END IF;
 FOR rel IN SELECT * FROM (VALUES
   ('public','funcionarios',ARRAY['id','nome','cargo','email','avatar_url','departamento','user_id','ativo','tenant_id']),
   ('public','clientes',ARRAY['id','razao_social','nome_fantasia','cpf_cnpj','telefone','email','tenant_id','ativo','classificacao']),
   ('private','pdv_cliente_termos',ARRAY['cliente_id','tenant_id','area','chave'])) t(s,n,allowed)
 LOOP
   IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname=rel.s AND c.relname=rel.n AND
       (has_table_privilege('anjolav_api',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        OR has_any_column_privilege('anjolav_api',c.oid,'INSERT,UPDATE,REFERENCES'))) THEN
     RAISE EXCEPTION 'API herdou privilégio de escrita excessivo em %.%',rel.s,rel.n;
   END IF;
   IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
      WHERE n.nspname=rel.s AND c.relname=rel.n
        AND NOT (a.attname=ANY(rel.allowed))
        AND has_column_privilege('anjolav_api',c.oid,a.attnum,'SELECT')) THEN
     RAISE EXCEPTION 'API herdou SELECT fora das colunas aprovadas em %.%',rel.s,rel.n;
   END IF;
 END LOOP;
END
$post$;
COMMIT;

