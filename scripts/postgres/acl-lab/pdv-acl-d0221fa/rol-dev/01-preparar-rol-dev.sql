\set ON_ERROR_STOP on
SELECT set_config('anjolav.replay_admin_guard','LOCAL_DESCARTAVEL_REPLAY',false);
SELECT set_config('anjolav.replay_admin_system_id', :'lab_system_id',false);
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL standard_conforming_strings=on;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='120s';
DO $target$
DECLARE observed_id text;
BEGIN
 SELECT system_identifier::text INTO observed_id FROM pg_control_system();
 IF current_database() !~ '^anjolav_replay_lab_[0-9a-f]{16}$'
 OR current_setting('anjolav.replay_admin_guard',true) IS DISTINCT FROM 'LOCAL_DESCARTAVEL_REPLAY'
 OR current_setting('anjolav.replay_admin_system_id',true) IS DISTINCT FROM observed_id
 OR current_setting('server_version_num')::integer / 10000<>17
 OR session_user<>'postgres' OR current_user<>'postgres'
 OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='postgres' AND rolsuper)
 OR inet_server_addr() IS NOT NULL
 OR EXISTS (SELECT 1 FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid())
 THEN RAISE EXCEPTION 'Não é a sessão local postgres exclusiva do clone descartável vinculado'; END IF;
END $target$;
-- Role dedicada, sem LOGIN, memberships, propriedade de tabelas ou CREATE.
DO $role$
DECLARE r record;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_pdv_baixa_owner') THEN
   CREATE ROLE anjolav_pdv_baixa_owner NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
 END IF;
 SELECT * INTO r FROM pg_roles WHERE rolname='anjolav_pdv_baixa_owner';
 IF r.rolcanlogin OR r.rolinherit OR r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication
  OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid)
  OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relowner=r.oid AND c.relkind IN ('r','p','v','m','f','S') AND n.nspname !~ '^pg_')
  OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
    AND has_schema_privilege(r.oid,n.oid,'CREATE'))
  OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.proowner=r.oid)
 THEN RAISE EXCEPTION 'Role de baixa ausente ou insegura, ou já possui funções'; END IF;
 IF EXISTS (SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE a.grantee=r.oid AND a.is_grantable)
  OR EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE a.grantee=r.oid AND a.is_grantable)
  OR EXISTS (SELECT 1 FROM pg_attribute c CROSS JOIN LATERAL aclexplode(c.attacl) a WHERE a.grantee=r.oid AND a.is_grantable)
  OR EXISTS (SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a WHERE a.grantee=r.oid AND a.is_grantable)
 THEN RAISE EXCEPTION 'Role de baixa possui grant option'; END IF;
 IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
  AND a.grantee=r.oid AND p.oid NOT IN (to_regprocedure('auth.uid()'),to_regprocedure('private.current_tenant_id()'),
   to_regprocedure('private.has_any_module_access(text[])'),to_regprocedure('private.can_access_area(text)'),
   to_regprocedure('private.pdv_actor_allowed(uuid,uuid,text,text[])'))) THEN
  RAISE EXCEPTION 'EXECUTE adicional concedido à role de baixa'; END IF;
 IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind='S'
   AND has_sequence_privilege(r.oid,c.oid,'USAGE,SELECT,UPDATE')) THEN
  RAISE EXCEPTION 'Privilégio não solicitado em sequência'; END IF;
 IF EXISTS (SELECT 1 FROM pg_namespace n CROSS JOIN pg_roles other
  WHERE n.nspname IN ('public','private','auth') AND other.rolname<>'postgres' AND other.rolname !~ '^pg_'
    AND has_schema_privilege(other.oid,n.oid,'CREATE')) THEN
  RAISE EXCEPTION 'Schema de função privilegiada gravável por outro papel'; END IF;
END $role$;
-- Hashes fixam as dependências de autenticação e autorização, não sua execução.
DO $deps$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('auth.uid()','ea3b41bf29e2ad573067939329aa088e',false),
  ('private.current_tenant_id()','b89b7ae3e805d8a0df19c4c75f60c2de',true),
  ('private.has_any_module_access(text[])','1e7e54e6e31d05ea1bb45e9c07049cfd',true),
  ('private.can_access_area(text)','51c2b66924596bef78f881cd6e087172',true),
  ('private.pdv_actor_allowed(uuid,uuid,text,text[])','d3a96eeda8c4a8d5e02e1087e1e64a58',true)
 ) AS v(sig,digest,definer) LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_roles o ON o.oid=p.proowner
    WHERE p.oid=to_regprocedure(r.sig) AND p.prosecdef=r.definer AND md5(pg_get_functiondef(p.oid))=r.digest
     AND (NOT r.definer OR (o.rolname='anjolav_context_owner' AND NOT o.rolcanlogin AND NOT o.rolsuper
      AND NOT o.rolbypassrls AND NOT o.rolcreaterole AND NOT o.rolcreatedb AND NOT o.rolreplication
      AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=o.oid OR m.member=o.oid)))
     AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0))
  THEN RAISE EXCEPTION 'Dependência de contexto divergente: %',r.sig; END IF;
 END LOOP;
 IF has_function_privilege('anjolav_api','private.pdv_actor_allowed(uuid,uuid,text,text[])','EXECUTE') THEN
  RAISE EXCEPTION 'Helper de autorização exposto à API'; END IF;
END $deps$;
DO $context_surface$
DECLARE ctx oid; pdv oid; bad integer;
BEGIN
 SELECT oid INTO ctx FROM pg_roles WHERE rolname='anjolav_context_owner';
 SELECT oid INTO pdv FROM pg_roles WHERE rolname='anjolav_pdv_owner';
 IF ctx IS NULL OR pdv IS NULL THEN RAISE EXCEPTION 'Owners de contexto e PDV ausentes'; END IF;
 -- No function owned by pdv may be exposed when the helper is granted; no
 -- trigger can reach it indirectly even without an explicit EXECUTE grant.
 IF EXISTS (SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    WHERE p.proowner=pdv AND a.grantee<>pdv)
 OR EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE p.proowner=pdv AND NOT t.tgisinternal)
 THEN RAISE EXCEPTION 'Owner PDV já possui função exposta ou trigger'; END IF;
 -- These are the ten definer bodies isolated by stage 02; an extra or changed
 -- context-owner function is not silently authorized by moving the helper.
 WITH expected(sig,digest) AS (VALUES
 ('private.admin_mfa_satisfied(uuid)','f8fd89367a9850a6951b349b1b176fec'),
 ('private.can_access_area(text)','51c2b66924596bef78f881cd6e087172'),
 ('private.current_tenant_id()','b89b7ae3e805d8a0df19c4c75f60c2de'),
 ('private.has_any_module_access(text[])','1e7e54e6e31d05ea1bb45e9c07049cfd'),
 ('private.is_platform_admin(uuid)','c342b17acbeee019a82eab52ee2113ac'),
 ('private.is_tenant_admin(uuid)','355147c5fbf91d77052861b9e5475205'),
 ('private.is_tenant_admin_member(uuid)','5b959d6ce6e39324ae99f8678c459690'),
 ('private.is_tenant_member(uuid)','e6b02d9842d265883fe3f83861f958fb'),
 ('public.get_my_security_context()','31fc39d704cc5500b588bf0938cd6449'),
 ('public.get_my_tenant_context()','cf2e223366c016935f808a534e179799'))
 SELECT count(*) INTO bad FROM expected e LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.sig)
 WHERE p.oid IS NULL OR p.proowner<>ctx OR NOT p.prosecdef OR md5(pg_get_functiondef(p.oid))<>e.digest;
 IF bad<>0 OR (SELECT count(*) FROM pg_proc WHERE proowner=ctx)<>11
  OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.proowner=ctx AND p.oid<>to_regprocedure('private.pdv_actor_allowed(uuid,uuid,text,text[])') AND pg_get_functiondef(p.oid) ~* '\mpdv_actor_allowed\M')
 THEN RAISE EXCEPTION 'Conjunto de funções do contexto divergente'; END IF;
 -- SECURITY DEFINER bodies use these schemas in their search paths. A role
 -- capable of CREATE there could shadow names used in a privileged function.
 IF EXISTS (SELECT 1 FROM pg_roles r CROSS JOIN pg_namespace n
  WHERE r.rolname<>'postgres' AND r.rolname !~ '^pg_' AND n.nspname IN ('public','private','auth')
   AND has_schema_privilege(r.oid,n.oid,'CREATE')) THEN
  RAISE EXCEPTION 'Schema de função privilegiada gravável por outro papel'; END IF;
END $context_surface$;

CREATE TEMP TABLE tenant_memberships (user_id uuid,tenant_id uuid) ON COMMIT DROP;
CREATE TEMP TABLE tenants (id uuid) ON COMMIT DROP;
CREATE TEMP TABLE funcionarios (id uuid,user_id uuid,tenant_id uuid) ON COMMIT DROP;
CREATE TEMP TABLE modulo_permissoes (funcionario_id uuid,tenant_id uuid) ON COMMIT DROP;
CREATE TEMP TABLE area_permissoes (user_id uuid) ON COMMIT DROP;
CREATE POLICY ref_actor ON pg_temp.tenant_memberships FOR SELECT TO anjolav_context_owner
 USING (user_id=(SELECT auth.uid()));
CREATE POLICY ref_actor ON pg_temp.tenants FOR SELECT TO anjolav_context_owner
 USING (EXISTS (SELECT 1 FROM public.tenant_memberships m WHERE m.tenant_id=tenants.id AND m.user_id=(SELECT auth.uid())));
CREATE POLICY ref_actor ON pg_temp.funcionarios FOR SELECT TO anjolav_context_owner
 USING (user_id=(SELECT auth.uid()));
CREATE POLICY ref_actor ON pg_temp.modulo_permissoes FOR SELECT TO anjolav_context_owner
 USING (EXISTS (SELECT 1 FROM public.funcionarios f WHERE f.id=modulo_permissoes.funcionario_id
 AND f.tenant_id=modulo_permissoes.tenant_id AND f.user_id=(SELECT auth.uid())));
CREATE POLICY ref_actor ON pg_temp.area_permissoes FOR SELECT TO anjolav_context_owner
 USING (user_id=(SELECT auth.uid()));
DO $policy_equivalence$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('tenant_memberships','anjolav_ctx_memberships'),('tenants','anjolav_ctx_tenants'),
 ('funcionarios','anjolav_ctx_employees'),('modulo_permissoes','anjolav_ctx_modules'),
 ('area_permissoes','anjolav_ctx_areas')) AS v(tab,pol) LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_policy actual JOIN pg_policy reference
    ON reference.polrelid=to_regclass('pg_temp.'||r.tab) AND reference.polname='ref_actor'
    WHERE actual.polrelid=to_regclass('public.'||r.tab) AND actual.polname=r.pol
      AND pg_get_expr(actual.polqual,actual.polrelid) IS NOT DISTINCT FROM pg_get_expr(reference.polqual,reference.polrelid)
      AND actual.polwithcheck IS NULL) THEN
   RAISE EXCEPTION 'Expressão da policy diverge da etapa 02: %.%',r.tab,r.pol;
  END IF;
 END LOOP;
END $policy_equivalence$;
DO $actor_preflight$
DECLARE p record; ctx oid; pdv oid; quarantine oid; r record; col record; expected_acl aclitem[];
BEGIN
 SELECT oid INTO ctx FROM pg_roles WHERE rolname='anjolav_context_owner';
 SELECT oid INTO pdv FROM pg_roles WHERE rolname='anjolav_pdv_owner';
 SELECT oid INTO quarantine FROM pg_roles WHERE rolname='anjolav_acl_quarantine';
 IF ctx IS NULL OR pdv IS NULL OR quarantine IS NULL THEN RAISE EXCEPTION 'Roles exigidas ausentes'; END IF;
 FOR r IN SELECT * FROM pg_roles WHERE oid IN (ctx,pdv,quarantine) LOOP
  IF r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication
   OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid)
   OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
     AND has_schema_privilege(r.oid,n.oid,'CREATE'))
   OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE c.relowner=r.oid AND c.relkind IN ('r','p','v','m','f') AND n.nspname !~ '^pg_' AND n.nspname<>'information_schema')
  THEN RAISE EXCEPTION 'Owner inseguro: %',r.rolname; END IF;
 END LOOP;
 IF NOT has_schema_privilege(pdv,'private','USAGE') OR NOT has_schema_privilege(ctx,'public','USAGE')
  OR NOT has_schema_privilege(ctx,'auth','USAGE') OR NOT has_function_privilege(ctx,'auth.uid()','EXECUTE')
  OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('auth.uid()')
     AND NOT prosecdef AND md5(pg_get_functiondef(oid))='ea3b41bf29e2ad573067939329aa088e') THEN
  RAISE EXCEPTION 'USAGE ou auth.uid ausente/divergente'; END IF;
 SELECT q.oid,q.proowner,q.proacl,q.proconfig,q.prosecdef,md5(pg_get_functiondef(q.oid)) AS digest INTO p
  FROM pg_proc q WHERE q.oid=to_regprocedure('private.pdv_actor_allowed(uuid,uuid,text,text[])');
 expected_acl := ARRAY[format('%I=X/%I','anjolav_context_owner','anjolav_context_owner')::aclitem,format('%I=X/%I','anjolav_pdv_owner','anjolav_context_owner')::aclitem];
 IF EXISTS (SELECT 1 FROM unnest(p.proacl) a WHERE a=format('%I=X/%I','anjolav_pdv_baixa_owner','anjolav_context_owner')::aclitem) THEN
  expected_acl:=array_append(expected_acl,format('%I=X/%I','anjolav_pdv_baixa_owner','anjolav_context_owner')::aclitem);
 END IF;
 IF p.oid IS NULL OR p.prosecdef IS DISTINCT FROM true OR p.digest IS DISTINCT FROM 'd3a96eeda8c4a8d5e02e1087e1e64a58'
  OR p.proowner IS DISTINCT FROM (SELECT oid FROM pg_roles WHERE rolname='anjolav_context_owner')
  OR (SELECT array_agg(a ORDER BY a::text) FROM unnest(p.proacl) a)
     IS DISTINCT FROM (SELECT array_agg(a ORDER BY a::text) FROM unnest(expected_acl) a)
  OR has_function_privilege('anjolav_api',p.oid,'EXECUTE') THEN
  RAISE EXCEPTION 'Actor helper ou ACL fora do estado exato esperado'; END IF;
 -- This is deliberately narrower than accepting any enabled RLS policy: only the
 -- stage-02 named SELECT policy can apply, with no additional PUBLIC policy.
 -- Os caminhos de aplicação verificam adicionalmente as expressões compiladas.
 FOR r IN SELECT * FROM (VALUES
  ('tenant_memberships','anjolav_ctx_memberships',ARRAY['tenant_id','user_id','enabled','is_active','role']::text[]),
  ('tenants','anjolav_ctx_tenants',ARRAY['id','status','nome','slug']::text[]),
  ('funcionarios','anjolav_ctx_employees',ARRAY['id','user_id','tenant_id','ativo']::text[]),
  ('modulo_permissoes','anjolav_ctx_modules',ARRAY['funcionario_id','tenant_id','tem_acesso','modulo_key']::text[]),
  ('area_permissoes','anjolav_ctx_areas',ARRAY['user_id','tenant_id','area']::text[])
 ) AS t(name,policy,allowed) LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname=r.name AND c.relkind IN ('r','p') AND c.relrowsecurity
   AND EXISTS (SELECT 1 FROM pg_policy pol WHERE pol.polrelid=c.oid AND pol.polname=r.policy
     AND pol.polcmd='r' AND pol.polpermissive AND pol.polroles=ARRAY[ctx]::oid[] AND pol.polqual IS NOT NULL)
   AND NOT EXISTS (SELECT 1 FROM pg_policy pol WHERE pol.polrelid=c.oid AND (0=ANY(pol.polroles) OR ctx=ANY(pol.polroles))
     AND (pol.polname<>r.policy OR pol.polcmd<>'r' OR pol.polroles<>ARRAY[ctx]::oid[]))
   AND NOT has_table_privilege(ctx,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
  THEN RAISE EXCEPTION 'RLS ou privilégio de tabela incompatível: %',r.name; END IF;
  FOR col IN SELECT a.attname,a.attnum,c.oid AS relid FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=r.name
     AND a.attnum>0 AND NOT a.attisdropped LOOP
   IF has_column_privilege(ctx,col.relid,col.attnum,'SELECT') IS DISTINCT FROM (col.attname=ANY(r.allowed))
    OR has_column_privilege(ctx,col.relid,col.attnum,'INSERT,UPDATE,REFERENCES') THEN
    RAISE EXCEPTION 'Privilégio de coluna inesperado: %.%',r.name,col.attname; END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM unnest(r.allowed) a(name) WHERE NOT EXISTS
   (SELECT 1 FROM pg_attribute x WHERE x.attrelid=to_regclass('public.'||r.name) AND x.attname=a.name AND x.attnum>0 AND NOT x.attisdropped))
  THEN RAISE EXCEPTION 'Coluna exigida ausente: %',r.name; END IF;
 END LOOP;
END $actor_preflight$;
-- As policies de referência compiladas permitem reconhecer execução repetida
-- sem aceitar silenciosamente uma expressão divergente.
CREATE TEMP TABLE ordens_servico(id uuid,tenant_id uuid,origem text) ON COMMIT DROP;
CREATE TEMP TABLE pdv_pagamentos(tenant_id uuid,ordem_servico_id uuid) ON COMMIT DROP;
CREATE POLICY ref_baixa_ordem ON pg_temp.ordens_servico FOR SELECT TO anjolav_pdv_baixa_owner
 USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
  AND (SELECT private.has_any_module_access(ARRAY['caixa','ordens','producao']::text[]))
  AND origem IN ('industrial','residencial','loja')
  AND private.can_access_area(CASE WHEN origem='loja' THEN 'residencial' ELSE origem END));
CREATE POLICY ref_baixa_pagamento ON pg_temp.pdv_pagamentos FOR SELECT TO anjolav_pdv_baixa_owner
 USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.ordens_servico o
    WHERE o.id=pdv_pagamentos.ordem_servico_id AND o.tenant_id=pdv_pagamentos.tenant_id));
DO $table_guard$
DECLARE r record; a record; role_oid oid := (SELECT oid FROM pg_roles WHERE rolname='anjolav_pdv_baixa_owner');
BEGIN
 FOR r IN SELECT * FROM (VALUES ('ordens_servico'),('pdv_pagamentos')) v(tab) LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid=to_regclass('public.'||r.tab) AND c.relkind IN ('r','p')
     AND c.relrowsecurity AND NOT pg_has_role(role_oid,c.relowner,'MEMBER')) THEN
   RAISE EXCEPTION 'RLS ou tabela incompatível: %',r.tab; END IF;
  IF EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=to_regclass('public.'||r.tab)
     AND (0=ANY(p.polroles) OR role_oid=ANY(p.polroles))
     AND NOT ((r.tab='ordens_servico' AND p.polname IN ('anjolav_baixa_select','anjolav_baixa_update'))
       OR (r.tab='pdv_pagamentos' AND p.polname='anjolav_baixa_select'))) THEN
   RAISE EXCEPTION 'Policy adicional aplicável ao owner de baixa: %',r.tab; END IF;
  IF has_table_privilege(role_oid,to_regclass('public.'||r.tab),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
   RAISE EXCEPTION 'ACL de tabela ampla em %',r.tab; END IF;
 END LOOP;
 -- Antes de permitir a role ser usada, outros acessos efetivos a tabelas devem
 -- permanecer inexistentes; a verificação inclui privilégios concedidos a PUBLIC.
 IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f')
  AND c.oid NOT IN (to_regclass('public.ordens_servico'),to_regclass('public.pdv_pagamentos'))
  AND (has_table_privilege(role_oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege(role_oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) THEN
  RAISE EXCEPTION 'Role de baixa tem acesso a outras relações'; END IF;
 FOR a IN SELECT c.relname, c.oid AS relid,att.attnum,att.attname
  FROM pg_class c JOIN pg_attribute att ON att.attrelid=c.oid AND att.attnum>0 AND NOT att.attisdropped
  WHERE c.oid IN (to_regclass('public.ordens_servico'),to_regclass('public.pdv_pagamentos')) LOOP
  IF (has_column_privilege(role_oid,a.relid,a.attnum,'SELECT') AND NOT (
     (a.relname='ordens_servico' AND a.attname IN ('id','tenant_id','origem','status','valor_total','data_entrega')) OR
     (a.relname='pdv_pagamentos' AND a.attname IN ('tenant_id','ordem_servico_id','status','valor'))))
   OR (has_column_privilege(role_oid,a.relid,a.attnum,'UPDATE') AND NOT
     (a.relname='ordens_servico' AND a.attname IN ('status','data_entrega','status_logistica','updated_at')))
   OR has_column_privilege(role_oid,a.relid,a.attnum,'INSERT,REFERENCES') THEN
   RAISE EXCEPTION 'Coluna não autorizada: %.%',a.relname,a.attname; END IF;
 END LOOP;
END $table_guard$;
DO $policy$
DECLARE p record; role_oid oid := (SELECT oid FROM pg_roles WHERE rolname='anjolav_pdv_baixa_owner');
BEGIN
 -- Cada policy existente deve corresponder à expressão compilada de referência.
 FOR p IN SELECT * FROM (VALUES
  ('ordens_servico','anjolav_baixa_select','r','ref_baixa_ordem'),
  ('ordens_servico','anjolav_baixa_update','w','ref_baixa_ordem'),
  ('pdv_pagamentos','anjolav_baixa_select','r','ref_baixa_pagamento')
 ) v(tab,policy,cmd,reference) LOOP
  IF EXISTS (SELECT 1 FROM pg_policy x WHERE x.polrelid=to_regclass('public.'||p.tab) AND x.polname=p.policy)
    AND NOT EXISTS (SELECT 1 FROM pg_policy x JOIN pg_policy ref
     ON ref.polrelid=to_regclass('pg_temp.'||p.tab) AND ref.polname=p.reference
     WHERE x.polrelid=to_regclass('public.'||p.tab) AND x.polname=p.policy AND x.polcmd=p.cmd
      AND x.polpermissive AND x.polroles=ARRAY[role_oid]::oid[]
      AND pg_get_expr(x.polqual,x.polrelid) IS NOT DISTINCT FROM pg_get_expr(ref.polqual,ref.polrelid)
      AND (CASE WHEN p.cmd='w' THEN pg_get_expr(x.polwithcheck,x.polrelid) IS NOT DISTINCT FROM pg_get_expr(ref.polqual,ref.polrelid)
        ELSE x.polwithcheck IS NULL END)) THEN
    RAISE EXCEPTION 'Policy já existe com definição divergente: %.%',p.tab,p.policy; END IF;
 END LOOP;
 IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.ordens_servico'::regclass AND polname='anjolav_baixa_select') THEN
  CREATE POLICY anjolav_baixa_select ON public.ordens_servico FOR SELECT TO anjolav_pdv_baixa_owner
   USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
    AND (SELECT private.has_any_module_access(ARRAY['caixa','ordens','producao']::text[]))
    AND origem IN ('industrial','residencial','loja')
    AND private.can_access_area(CASE WHEN origem='loja' THEN 'residencial' ELSE origem END));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.ordens_servico'::regclass AND polname='anjolav_baixa_update') THEN
  CREATE POLICY anjolav_baixa_update ON public.ordens_servico FOR UPDATE TO anjolav_pdv_baixa_owner
   USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
    AND (SELECT private.has_any_module_access(ARRAY['caixa','ordens','producao']::text[]))
    AND origem IN ('industrial','residencial','loja')
    AND private.can_access_area(CASE WHEN origem='loja' THEN 'residencial' ELSE origem END))
   WITH CHECK (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
    AND (SELECT private.has_any_module_access(ARRAY['caixa','ordens','producao']::text[]))
    AND origem IN ('industrial','residencial','loja')
    AND private.can_access_area(CASE WHEN origem='loja' THEN 'residencial' ELSE origem END));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.pdv_pagamentos'::regclass AND polname='anjolav_baixa_select') THEN
  CREATE POLICY anjolav_baixa_select ON public.pdv_pagamentos FOR SELECT TO anjolav_pdv_baixa_owner
   USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.ordens_servico o WHERE o.id=pdv_pagamentos.ordem_servico_id AND o.tenant_id=pdv_pagamentos.tenant_id));
 END IF;
END $policy$;
GRANT USAGE ON SCHEMA public,private,auth TO anjolav_pdv_baixa_owner;
GRANT EXECUTE ON FUNCTION auth.uid(),private.current_tenant_id(),private.has_any_module_access(text[]),
 private.can_access_area(text),private.pdv_actor_allowed(uuid,uuid,text,text[]) TO anjolav_pdv_baixa_owner;
GRANT SELECT (id,tenant_id,origem,status,valor_total,data_entrega) ON public.ordens_servico TO anjolav_pdv_baixa_owner;
GRANT UPDATE (status,data_entrega,status_logistica,updated_at) ON public.ordens_servico TO anjolav_pdv_baixa_owner;
GRANT SELECT (tenant_id,ordem_servico_id,status,valor) ON public.pdv_pagamentos TO anjolav_pdv_baixa_owner;
DO $grant_postflight$
DECLARE x record; role_oid oid := (SELECT oid FROM pg_roles WHERE rolname='anjolav_pdv_baixa_owner');
BEGIN
 FOR x IN SELECT * FROM (VALUES
 ('ordens_servico','id','SELECT'),('ordens_servico','tenant_id','SELECT'),('ordens_servico','origem','SELECT'),
 ('ordens_servico','status','SELECT'),('ordens_servico','valor_total','SELECT'),('ordens_servico','data_entrega','SELECT'),
 ('ordens_servico','status','UPDATE'),('ordens_servico','data_entrega','UPDATE'),
 ('ordens_servico','status_logistica','UPDATE'),('ordens_servico','updated_at','UPDATE'),
 ('pdv_pagamentos','tenant_id','SELECT'),('pdv_pagamentos','ordem_servico_id','SELECT'),
 ('pdv_pagamentos','status','SELECT'),('pdv_pagamentos','valor','SELECT')
 ) AS v(tab,col,priv) LOOP
  IF NOT has_column_privilege(role_oid,to_regclass('public.'||x.tab),x.col,x.priv) THEN
   RAISE EXCEPTION 'Grant de coluna ausente: %.% %',x.tab,x.col,x.priv; END IF;
 END LOOP;
 FOR x IN SELECT * FROM (VALUES
  ('ordens_servico','anjolav_baixa_select','r','ref_baixa_ordem'),
  ('ordens_servico','anjolav_baixa_update','w','ref_baixa_ordem'),
  ('pdv_pagamentos','anjolav_baixa_select','r','ref_baixa_pagamento')
 ) v(tab,policy,cmd,reference) LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_policy p JOIN pg_policy ref
   ON ref.polrelid=to_regclass('pg_temp.'||x.tab) AND ref.polname=x.reference
   WHERE p.polrelid=to_regclass('public.'||x.tab) AND p.polname=x.policy AND p.polcmd=x.cmd
    AND p.polpermissive AND p.polroles=ARRAY[role_oid]::oid[]
    AND pg_get_expr(p.polqual,p.polrelid) IS NOT DISTINCT FROM pg_get_expr(ref.polqual,ref.polrelid)
    AND (CASE WHEN x.cmd='w' THEN pg_get_expr(p.polwithcheck,p.polrelid) IS NOT DISTINCT FROM pg_get_expr(ref.polqual,ref.polrelid)
      ELSE p.polwithcheck IS NULL END)) THEN
   RAISE EXCEPTION 'Policy pós-grant divergente: %.%',x.tab,x.policy; END IF;
 END LOOP;
 FOR x IN SELECT * FROM (VALUES ('auth.uid()'),('private.current_tenant_id()'),
  ('private.has_any_module_access(text[])'),('private.can_access_area(text)'),
  ('private.pdv_actor_allowed(uuid,uuid,text,text[])')) v(sig) LOOP
  IF NOT has_function_privilege(role_oid,to_regprocedure(x.sig),'EXECUTE') THEN
   RAISE EXCEPTION 'EXECUTE ausente: %',x.sig; END IF;
 END LOOP;
END $grant_postflight$;
-- Somente corpos em quarentena; não transfere ownership nem concede EXECUTE.
CREATE TEMP TABLE rol_before ON COMMIT DROP AS SELECT p.oid,p.proowner,p.proacl,p.proconfig,p.prosecdef
 FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.dar_baixa_rol_pdv(uuid)'),
 to_regprocedure('public.criar_pedido_atendimento_v2(uuid,uuid,date,boolean,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text,date,text,text,text,jsonb,numeric,boolean)'),
 to_regprocedure('public.criar_venda_pdv_com_taxa(uuid,uuid,date,boolean,numeric,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text)'));
DO $body_guard$
DECLARE p record;
BEGIN
 IF (SELECT count(*) FROM rol_before)<>3 THEN RAISE EXCEPTION 'Função de criação/baixa ausente'; END IF;
 FOR p IN SELECT x.*,r.rolname,r.rolcanlogin,r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolreplication
 FROM rol_before x JOIN pg_roles r ON r.oid=x.proowner LOOP
  IF NOT p.prosecdef OR p.rolname<>'anjolav_acl_quarantine' OR p.rolcanlogin OR p.rolsuper OR p.rolbypassrls
   OR p.rolcreaterole OR p.rolcreatedb OR p.rolreplication
   OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=p.proowner OR m.member=p.proowner)
   OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner)
   OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
      AND has_schema_privilege(p.proowner,n.oid,'CREATE'))
  THEN RAISE EXCEPTION 'Função não está isolada em quarentena'; END IF;
 END LOOP;
END $body_guard$;
DO $creation_patch$
DECLARE f record; definition text; original text; desired text;
 old_fragment text; new_fragment text; sale_call text; guarded_sale_call text;
 billed_anchor text; blocked_billed_anchor text;
BEGIN
 sale_call := 'v_result := public.criar_venda_pdv_com_taxa(_cliente_id,_caixa_id,_data_previsao_entrega,_urgente,_percentual_urgencia,_valor_desconto,v_delivery_fee,_motorista_id,_veiculo_id,_itens,_pagamento,_criado_por,_idempotency_key);';
 guarded_sale_call := sale_call || $guard$
  -- anjolav_rol_replay_guard_v1: the legacy fingerprint omits outer fields.
  IF jsonb_typeof(v_result) IS DISTINCT FROM 'object'
     OR jsonb_typeof(v_result->'idempotent') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'Resultado do atendimento inválido' USING ERRCODE='P4A02';
  END IF;
  IF (v_result->>'idempotent')::boolean THEN
    RAISE EXCEPTION 'Chave já utilizada; consulte o ROL antes de repetir' USING ERRCODE='P4A01';
  END IF;$guard$;
 billed_anchor := $billed_anchor$v_condicao := coalesce(v_config->>'condicao_pagamento','retirada');$billed_anchor$;
 blocked_billed_anchor := billed_anchor || $billed_guard$
  -- anjolav_pdv_billed_guard_v1: quarantined until linked-item trigger is reconciled.
  IF v_condicao='faturado' THEN
    RAISE EXCEPTION 'Atendimento faturado indisponível no PDV DEV' USING ERRCODE='P4A03';
  END IF;$billed_guard$;
 FOR f IN SELECT * FROM (VALUES
  ('public.criar_pedido_atendimento_v2(uuid,uuid,date,boolean,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text,date,text,text,text,jsonb,numeric,boolean)',
   '16015f7da69bace3ad8ee2625ce4b9ae','v_client',true),
  ('public.criar_venda_pdv_com_taxa(uuid,uuid,date,boolean,numeric,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text)',
   '2d01ded68a5cc4e0d38290323ac4c495','v_cliente',false)
 ) v(sig,digest,client_var,is_outer) LOOP
  definition:=pg_get_functiondef(to_regprocedure(f.sig));
  old_fragment:=format('SELECT * INTO %s FROM public.clientes WHERE id = _cliente_id FOR SHARE;',f.client_var);
  new_fragment:='IF auth.uid() IS NULL OR _criado_por IS DISTINCT FROM auth.uid() OR private.current_tenant_id() IS NULL THEN '
   ||'RAISE EXCEPTION ''Acesso ao atendimento negado'' USING ERRCODE=''42501''; END IF; '
   ||format('SELECT * INTO %s FROM public.clientes WHERE id = _cliente_id AND tenant_id = private.current_tenant_id() FOR SHARE;',f.client_var);
  original:=definition;
  IF NOT f.is_outer AND position(blocked_billed_anchor IN original)>0 THEN
   IF position(blocked_billed_anchor IN replace(original,blocked_billed_anchor,''))<>0 THEN
    RAISE EXCEPTION 'Guard de faturado duplicado: %',f.sig; END IF;
   original:=replace(original,blocked_billed_anchor,billed_anchor);
  END IF;
  IF f.is_outer AND position(guarded_sale_call IN original)>0 THEN
   IF position(guarded_sale_call IN replace(original,guarded_sale_call,''))<>0 THEN
    RAISE EXCEPTION 'Guard de replay duplicado: %',f.sig; END IF;
   original:=replace(original,guarded_sale_call,sale_call);
  END IF;
  IF position(new_fragment IN original)>0 THEN
   IF position(new_fragment IN replace(original,new_fragment,''))<>0 THEN
    RAISE EXCEPTION 'Guard de ator duplicado: %',f.sig; END IF;
   original:=replace(original,new_fragment,old_fragment);
  END IF;
  IF md5(original)<>f.digest THEN RAISE EXCEPTION 'Corpo de criação divergente: %',f.sig; END IF;
  IF position(old_fragment IN original)=0 OR position(old_fragment IN replace(original,old_fragment,''))<>0 THEN
   RAISE EXCEPTION 'Âncora de ator divergente: %',f.sig; END IF;
  desired:=replace(original,old_fragment,new_fragment);
  IF f.is_outer THEN
   IF position(sale_call IN desired)=0 OR position(sale_call IN replace(desired,sale_call,''))<>0 THEN
    RAISE EXCEPTION 'Âncora de replay divergente: %',f.sig; END IF;
   desired:=replace(desired,sale_call,guarded_sale_call);
  ELSE
   IF position(billed_anchor IN desired)=0 OR position(billed_anchor IN replace(desired,billed_anchor,''))<>0 THEN
    RAISE EXCEPTION 'Âncora de faturado divergente: %',f.sig; END IF;
   desired:=replace(desired,billed_anchor,blocked_billed_anchor);
  END IF;
  IF definition IS DISTINCT FROM desired THEN EXECUTE desired; END IF;
  IF pg_get_functiondef(to_regprocedure(f.sig)) IS DISTINCT FROM desired THEN
   RAISE EXCEPTION 'Pós-check da criação divergente: %',f.sig; END IF;
 END LOOP;
END $creation_patch$;
DO $close_patch$
DECLARE definition text;
BEGIN
 definition:=pg_get_functiondef(to_regprocedure('public.dar_baixa_rol_pdv(uuid)'));
 IF md5(definition)='832104681a90c872b6f1a3e68c334c14' THEN
  EXECUTE $close_definition$
CREATE OR REPLACE FUNCTION public.dar_baixa_rol_pdv(_ordem_servico_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  v_order public.ordens_servico%ROWTYPE;
  v_tenant uuid;
  v_actor uuid;
  v_area text;
  v_paid numeric(12,2);
  v_rows integer;
BEGIN
  v_actor := auth.uid();
  v_tenant := private.current_tenant_id();
  IF v_actor IS NULL OR v_tenant IS NULL OR _ordem_servico_id IS NULL
     OR private.has_any_module_access(ARRAY['caixa','ordens','producao']::text[]) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Acesso ao ROL negado' USING ERRCODE='42501';
  END IF;
  SELECT o.id,o.tenant_id,o.origem,o.status,o.valor_total,o.data_entrega
    INTO v_order.id,v_order.tenant_id,v_order.origem,v_order.status,v_order.valor_total,v_order.data_entrega
    FROM public.ordens_servico o
    WHERE o.id=_ordem_servico_id AND o.tenant_id=v_tenant FOR UPDATE;
  IF NOT FOUND OR coalesce(v_order.origem,'') NOT IN ('industrial','residencial','loja') THEN
    RAISE EXCEPTION 'Acesso ao ROL negado' USING ERRCODE='42501';
  END IF;
  v_area := CASE WHEN v_order.origem='loja' THEN 'residencial' ELSE v_order.origem END;
  IF private.can_access_area(v_area) IS DISTINCT FROM true
     OR private.pdv_actor_allowed(v_actor,v_tenant,v_area,ARRAY['caixa','ordens','producao']::text[]) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Acesso ao ROL negado' USING ERRCODE='42501';
  END IF;
  IF v_order.status IN ('entregue','cancelada','cancelado') THEN
    RAISE EXCEPTION 'Este ROL já está encerrado';
  END IF;
  SELECT coalesce(sum(p.valor),0) INTO v_paid FROM public.pdv_pagamentos p
   WHERE p.tenant_id=v_tenant AND p.ordem_servico_id=v_order.id AND p.status IN ('CONFIRMADO','EM_REVISAO');
  IF v_paid + 0.009 < coalesce(v_order.valor_total,0) THEN
    RAISE EXCEPTION 'Receba o saldo pendente antes de dar baixa neste ROL';
  END IF;
  UPDATE public.ordens_servico SET status='entregue',data_entrega=coalesce(data_entrega,current_date),
    status_logistica='entregue',updated_at=now() WHERE id=v_order.id AND tenant_id=v_tenant;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows<>1 THEN RAISE EXCEPTION 'Não foi possível concluir o ROL'; END IF;
  RETURN jsonb_build_object('id',v_order.id,'status','entregue','dataEntrega',current_date);
END;
$function$
$close_definition$;
 ELSIF md5(definition)<>'614189c3ac67ef76b29494fbf05cad3c' THEN
  RAISE EXCEPTION 'Definição de baixa desconhecida';
 END IF;
END $close_patch$;
DO $postflight$
BEGIN
 IF EXISTS (SELECT 1 FROM rol_before b LEFT JOIN pg_proc p ON p.oid=b.oid
  WHERE p.oid IS NULL OR p.proowner<>b.proowner OR p.proacl IS DISTINCT FROM b.proacl
   OR p.proconfig IS DISTINCT FROM b.proconfig OR p.prosecdef IS DISTINCT FROM b.prosecdef) THEN
  RAISE EXCEPTION 'Owner, OID, ACL ou configuração de função divergente'; END IF;
 IF md5(pg_get_functiondef(to_regprocedure('public.dar_baixa_rol_pdv(uuid)')))<>'614189c3ac67ef76b29494fbf05cad3c' THEN
  RAISE EXCEPTION 'Pós-check da baixa divergente'; END IF;
 IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid IN (SELECT oid FROM rol_before)
  AND has_function_privilege('anjolav_api',p.oid,'EXECUTE')) THEN
  RAISE EXCEPTION 'Função de ROL exposta à API'; END IF;
END $postflight$;
COMMIT;
