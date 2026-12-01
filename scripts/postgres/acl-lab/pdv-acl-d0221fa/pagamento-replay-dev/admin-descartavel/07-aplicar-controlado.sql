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
 IF bad<>0 OR (SELECT count(*) FROM pg_proc WHERE proowner=ctx)<>10
  OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.proowner=ctx AND pg_get_functiondef(p.oid) ~* '\mpdv_actor_allowed\M')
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
DO $preflight$
DECLARE p record; rel record;
BEGIN
 SELECT q.oid,q.proowner,q.proacl,q.proconfig,q.prosecdef,md5(pg_get_functiondef(q.oid)) AS digest
 INTO p FROM pg_proc q WHERE q.oid=to_regprocedure('public.registrar_pagamento_pdv(uuid,uuid,text,numeric,numeric,integer,text,text,text,text,text,uuid)');
 IF p.oid IS NULL OR p.prosecdef IS DISTINCT FROM true OR p.digest IS DISTINCT FROM '4db725fe108e77452d80e1c2e18fd802'
 OR pg_get_userbyid(p.proowner) NOT IN ('anjolav_acl_quarantine','anjolav_pdv_owner') THEN
  RAISE EXCEPTION 'Função ou owner fora da quarentena/revisão esperada'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles r WHERE r.oid=p.proowner AND NOT r.rolcanlogin AND NOT r.rolsuper
  AND NOT r.rolbypassrls AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolreplication)
 OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=p.proowner OR m.member=p.proowner)
 OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relowner=p.proowner AND c.relkind IN ('r','p','v','m','f') AND n.nspname !~ '^pg_' AND n.nspname<>'information_schema')
 OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
  AND has_schema_privilege(p.proowner,n.oid,'CREATE')) THEN
  RAISE EXCEPTION 'Owner de função inseguro'; END IF;
 IF EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner)
 THEN RAISE EXCEPTION 'Função exposta: EXECUTE deve permanecer somente no owner'; END IF;
 FOR rel IN SELECT * FROM (VALUES ('ordens_servico'),('caixas'),('pdv_pagamentos'),('caixa_movimentacoes'),
 ('categorias_financeiras'),('centros_custo'),('tenant_memberships'),('tenants'),('funcionarios'),
 ('modulo_permissoes'),('area_permissoes'),('audit_events'),('fidelidade_configuracoes'),('fidelidade_lancamentos')) v(name) LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname=rel.name AND c.relkind IN ('r','p') AND c.relrowsecurity
    AND NOT pg_has_role(p.proowner,c.relowner,'MEMBER')) THEN
   RAISE EXCEPTION 'Tabela/RLS/owner não auditável: %',rel.name; END IF;
 END LOOP;
 -- As funções diretamente chamadas devem corresponder ao catálogo auditado;
 -- SECURITY DEFINER transitivo jamais pode ser de owner elevado.
 FOR rel IN SELECT * FROM (VALUES
  ('auth.uid()','ea3b41bf29e2ad573067939329aa088e',false),
  ('private.current_tenant_id()','b89b7ae3e805d8a0df19c4c75f60c2de',true),
  ('private.has_any_module_access(text[])','1e7e54e6e31d05ea1bb45e9c07049cfd',true),
  ('private.can_access_area(text)','51c2b66924596bef78f881cd6e087172',true),
  ('private.pdv_actor_allowed(uuid,uuid,text,text[])','d3a96eeda8c4a8d5e02e1087e1e64a58',true),
  ('private.recalcular_pagamento_os(uuid)','f350b5543cbde09bdfbdb41f36b8d1c6',true)
 ) v(signature,digest,definer) LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_proc q JOIN pg_roles owner ON owner.oid=q.proowner
   WHERE q.oid=to_regprocedure(rel.signature) AND q.prosecdef=rel.definer
    AND md5(pg_get_functiondef(q.oid))=rel.digest
    AND (NOT q.prosecdef OR (NOT owner.rolsuper AND NOT owner.rolbypassrls AND NOT owner.rolcanlogin
       AND NOT owner.rolcreaterole AND NOT owner.rolcreatedb AND NOT owner.rolreplication
       AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=owner.oid OR m.member=owner.oid)))
    AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(q.proacl,acldefault('f',q.proowner))) a
      WHERE a.grantee=0 AND a.privilege_type='EXECUTE')) THEN
   RAISE EXCEPTION 'Dependência ausente/insegura: %',rel.signature; END IF;
 END LOOP;
 IF EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
   JOIN pg_proc q ON q.oid=t.tgfoid JOIN pg_roles owner ON owner.oid=q.proowner
   WHERE n.nspname='public' AND c.relname IN ('ordens_servico','caixas','pdv_pagamentos','caixa_movimentacoes')
    AND NOT t.tgisinternal AND q.prosecdef AND (owner.rolsuper OR owner.rolbypassrls OR owner.rolcanlogin
      OR owner.rolcreaterole OR owner.rolcreatedb OR owner.rolreplication
      OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=owner.oid OR m.member=owner.oid))) THEN
  RAISE EXCEPTION 'Owner de trigger SECURITY DEFINER inseguro'; END IF;
 -- Triggers existentes devem continuar ativos; o manifesto também fixa definições e ACLs.
 IF EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN ('ordens_servico','caixas','pdv_pagamentos','caixa_movimentacoes')
 AND NOT t.tgisinternal AND t.tgenabled='D') THEN RAISE EXCEPTION 'Trigger desabilitado'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=i.indkey[0]
  WHERE i.indrelid='public.pdv_pagamentos'::regclass AND i.indisunique AND i.indisvalid AND i.indisready AND i.indimmediate
   AND i.indnkeyatts=1 AND i.indnatts=1 AND i.indpred IS NULL AND i.indexprs IS NULL
   AND a.attname='idempotency_key' AND a.attnotnull AND a.atttypid='text'::regtype)
 OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.pdv_pagamentos'::regclass AND attname='tenant_id'
  AND attnum>0 AND NOT attisdropped AND attnotnull AND atttypid='uuid'::regtype)
 OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.pdv_pagamentos'::regclass AND attname='metadata'
  AND attnum>0 AND NOT attisdropped AND attnotnull AND atttypid='jsonb'::regtype) THEN
  RAISE EXCEPTION 'Índice, tenant ou metadata incompatíveis'; END IF;
END $preflight$;
CREATE TEMP TABLE original_function ON COMMIT DROP AS SELECT oid,proowner,proacl,proconfig,prosecdef
 FROM pg_proc WHERE oid=to_regprocedure('public.registrar_pagamento_pdv(uuid,uuid,text,numeric,numeric,integer,text,text,text,text,text,uuid)');
DO $batch_preflight$
DECLARE p record; single_owner oid;
BEGIN
 SELECT q.oid,q.proowner,q.proacl,q.proconfig,q.prosecdef,md5(pg_get_functiondef(q.oid)) AS digest
  INTO p FROM pg_proc q WHERE q.oid=to_regprocedure('public.registrar_pagamentos_pdv_lote(uuid,uuid,text,jsonb,text,uuid)');
 SELECT proowner INTO single_owner FROM pg_proc WHERE oid=to_regprocedure('public.registrar_pagamento_pdv(uuid,uuid,text,numeric,numeric,integer,text,text,text,text,text,uuid)');
 IF p.oid IS NULL OR p.prosecdef IS DISTINCT FROM true OR p.digest IS DISTINCT FROM 'aa9b77fad20000a0486579c70695c1a9'
  OR p.proowner IS DISTINCT FROM single_owner THEN
  RAISE EXCEPTION 'Lote divergente ou owners das funções de pagamento diferentes'; END IF;
 -- O owner comum já foi validado pelo preflight da função individual.
 IF EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner)
 THEN RAISE EXCEPTION 'Lote exposto: EXECUTE deve permanecer somente no owner'; END IF;
END $batch_preflight$;
CREATE TEMP TABLE original_batch ON COMMIT DROP AS SELECT oid,proowner,proacl,proconfig,prosecdef
 FROM pg_proc WHERE oid=to_regprocedure('public.registrar_pagamentos_pdv_lote(uuid,uuid,text,jsonb,text,uuid)');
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
 expected_acl := ARRAY[format('%I=X/%I','anjolav_acl_quarantine','anjolav_acl_quarantine')::aclitem];
 IF p.oid IS NULL OR p.prosecdef IS DISTINCT FROM true OR p.digest IS DISTINCT FROM 'd3a96eeda8c4a8d5e02e1087e1e64a58'
  OR p.proowner IS DISTINCT FROM (SELECT oid FROM pg_roles WHERE rolname='anjolav_acl_quarantine')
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
CREATE TEMP TABLE actor_before ON COMMIT DROP AS SELECT oid,proconfig,prosecdef FROM pg_proc WHERE oid=to_regprocedure('private.pdv_actor_allowed(uuid,uuid,text,text[])');
DO $install$
BEGIN
 EXECUTE $funcao_dev$
CREATE OR REPLACE FUNCTION public.registrar_pagamento_pdv(_ordem_servico_id uuid, _caixa_id uuid, _metodo text, _valor numeric, _valor_recebido numeric, _parcelas integer, _bandeira text, _nsu text, _codigo_autorizacao text, _momento text, _idempotency_key text, _criado_por uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  v_os public.ordens_servico%ROWTYPE;
  v_caixa public.caixas%ROWTYPE;
  v_existente public.pdv_pagamentos%ROWTYPE;
  v_pagamento public.pdv_pagamentos%ROWTYPE;
  v_pago numeric(12,2);
  v_pendente numeric(12,2);
  v_recebido numeric(12,2);
  v_troco numeric(12,2);
  v_resumo jsonb;
  v_tenant uuid;
  v_area text;
  v_fingerprint text;
  v_replay_status text;
BEGIN
  -- Actor and tenant are checked before looking up an idempotency key.
  v_tenant := private.current_tenant_id();
  IF auth.uid() IS NULL OR _criado_por IS NULL OR auth.uid() IS DISTINCT FROM _criado_por
     OR v_tenant IS NULL THEN
    RAISE EXCEPTION 'Acesso ao pagamento negado' USING ERRCODE='42501';
  END IF;
  IF _idempotency_key IS NULL OR _idempotency_key !~ '^[A-Za-z0-9:._-]{8,220}$'
     OR _ordem_servico_id IS NULL OR _caixa_id IS NULL THEN
    RAISE EXCEPTION 'Parâmetros de pagamento inválidos' USING ERRCODE='22023';
  END IF;
  SELECT o.id,o.tenant_id,o.origem,o.condicao_pagamento,o.status,o.valor_total,o.cliente_id,o.numero
    INTO v_os.id,v_os.tenant_id,v_os.origem,v_os.condicao_pagamento,v_os.status,v_os.valor_total,v_os.cliente_id,v_os.numero
    FROM public.ordens_servico o WHERE o.id=_ordem_servico_id AND o.tenant_id=v_tenant FOR UPDATE;
  IF NOT FOUND OR coalesce(v_os.origem,'') NOT IN ('industrial','residencial','loja') THEN
    RAISE EXCEPTION 'Acesso ao pagamento negado' USING ERRCODE='42501';
  END IF;
  v_area := CASE WHEN v_os.origem='loja' THEN 'residencial' ELSE v_os.origem END;
  IF private.has_any_module_access(ARRAY['caixa']::text[]) IS DISTINCT FROM true
     OR private.can_access_area(v_area) IS DISTINCT FROM true
     OR private.pdv_actor_allowed(_criado_por,v_tenant,v_area,ARRAY['caixa']::text[]) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Acesso ao pagamento negado' USING ERRCODE='42501';
  END IF;
  SELECT c.id,c.status INTO v_caixa.id,v_caixa.status FROM public.caixas c
   WHERE c.id=_caixa_id AND c.tenant_id=v_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Acesso ao pagamento negado' USING ERRCODE='42501'; END IF;

  IF _metodo IS NULL OR upper(_metodo) NOT IN ('DINHEIRO', 'PIX', 'CARTAO_CREDITO', 'CARTAO_DEBITO') THEN
    RAISE EXCEPTION 'Método manual de pagamento inválido';
  END IF;
  IF _momento IS NULL OR _momento NOT IN ('ENTRADA', 'RETIRADA') THEN
    RAISE EXCEPTION 'Momento do pagamento inválido';
  END IF;
  IF _parcelas IS NULL OR _parcelas < 1 OR _parcelas > 24 OR
     (upper(_metodo) <> 'CARTAO_CREDITO' AND _parcelas <> 1) THEN
    RAISE EXCEPTION 'Parcelamento inválido';
  END IF;
  IF upper(_metodo) IN ('CARTAO_CREDITO', 'CARTAO_DEBITO') AND
     nullif(trim(coalesce(_nsu, '')), '') IS NULL AND
     nullif(trim(coalesce(_codigo_autorizacao, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Informe o NSU ou o código de autorização da maquininha';
  END IF;
  IF _valor IS NULL OR _valor::text IN ('NaN','Infinity','-Infinity') OR round(_valor,2)<=0
     OR round(_valor,2)>9999999.99 OR (_valor_recebido IS NOT NULL
       AND _valor_recebido::text IN ('NaN','Infinity','-Infinity')) THEN
    RAISE EXCEPTION 'Valor de pagamento inválido' USING ERRCODE='22023';
  END IF;
  v_recebido := CASE WHEN upper(_metodo)='DINHEIRO' THEN round(coalesce(_valor_recebido,0),2) ELSE NULL END;
  IF upper(_metodo)='DINHEIRO' AND (v_recebido<round(_valor,2) OR v_recebido>9999999.99) THEN
    RAISE EXCEPTION 'Valor recebido inválido' USING ERRCODE='22023';
  END IF;
  -- Canonical persisted semantics, versioned; no raw payment details in metadata.
  v_fingerprint := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.jsonb_build_array('anjolav.payment.v1',v_tenant,_criado_por,_ordem_servico_id,_caixa_id,
      upper(_metodo),round(_valor,2),v_recebido,_parcelas,
      nullif(left(trim(coalesce(_bandeira,'')),50),''),
      nullif(left(trim(coalesce(_nsu,'')),100),''),
      nullif(left(trim(coalesce(_codigo_autorizacao,'')),100),''),_momento,_idempotency_key)::text,'UTF8')),'hex');
  -- Lock ordering: order -> cash -> payment key; the outer batch locks the order before calling us.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('anjolav.payment.v1:'||_idempotency_key,0));
  SELECT p.id,p.ordem_servico_id,p.caixa_id,p.criado_por,p.metadata,p.status
    INTO v_existente.id,v_existente.ordem_servico_id,v_existente.caixa_id,v_existente.criado_por,v_existente.metadata,v_existente.status
    FROM public.pdv_pagamentos p WHERE p.tenant_id=v_tenant AND p.idempotency_key=_idempotency_key;
  IF FOUND THEN
    IF v_existente.ordem_servico_id IS DISTINCT FROM _ordem_servico_id
       OR v_existente.caixa_id IS DISTINCT FROM _caixa_id
       OR v_existente.criado_por IS DISTINCT FROM _criado_por
       OR v_existente.metadata->>'anjolav_payment_fingerprint_v1' IS DISTINCT FROM v_fingerprint THEN
      RAISE EXCEPTION 'Chave de pagamento não pode ser reutilizada' USING ERRCODE='P4A01';
    END IF;
    -- Replay is read-only: never run the updating recalculation routine here.
    SELECT round(coalesce(sum(valor),0)::numeric,2) INTO v_pago FROM public.pdv_pagamentos
     WHERE tenant_id=v_tenant AND ordem_servico_id=v_os.id AND status IN ('CONFIRMADO','EM_REVISAO');
    v_replay_status := CASE WHEN v_pago<=0 THEN 'pendente'
      WHEN v_pago+0.009>=coalesce(v_os.valor_total,0) THEN 'pago' ELSE 'parcial' END;
    RETURN jsonb_build_object('paymentId',v_existente.id,'paymentStatus',v_existente.status,
      'orderStatus',v_replay_status,'paidValue',least(v_pago,coalesce(v_os.valor_total,0)),
      'pendingValue',greatest(coalesce(v_os.valor_total,0)-v_pago,0));
  END IF;
  -- State/amount checks below apply only to new payments, not a valid replay.
  IF v_os.condicao_pagamento='faturado' OR v_os.status IN ('cancelada','cancelado','entregue') THEN
    RAISE EXCEPTION 'OS inválida para recebimento' USING ERRCODE='P4A02';
  END IF;
  IF v_caixa.status IS DISTINCT FROM 'ABERTO' THEN RAISE EXCEPTION 'O caixa informado não está aberto' USING ERRCODE='P4A02'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.pdv_pagamentos
    WHERE tenant_id=v_tenant AND ordem_servico_id = _ordem_servico_id
      AND metodo = 'PIX'
      AND status IN ('PENDENTE', 'PROCESSANDO')
  ) THEN
    RAISE EXCEPTION 'Cancele o PIX pendente antes de registrar outro pagamento';
  END IF;

  SELECT round(coalesce(sum(valor), 0)::numeric, 2)
  INTO v_pago
  FROM public.pdv_pagamentos
  WHERE tenant_id=v_tenant AND ordem_servico_id = _ordem_servico_id
    AND status IN ('CONFIRMADO', 'EM_REVISAO');
  v_pendente := round(coalesce(v_os.valor_total, 0)::numeric - v_pago, 2);

  IF _valor IS NULL OR round(_valor, 2) <= 0 OR round(_valor, 2) > v_pendente + 0.009 THEN
    RAISE EXCEPTION 'Valor inválido ou superior ao saldo da OS';
  END IF;

  v_recebido := CASE WHEN upper(_metodo) = 'DINHEIRO' THEN round(coalesce(_valor_recebido, 0), 2) ELSE NULL END;
  IF upper(_metodo) = 'DINHEIRO' AND v_recebido < round(_valor, 2) THEN
    RAISE EXCEPTION 'O valor recebido em dinheiro é insuficiente';
  END IF;
  v_troco := CASE WHEN upper(_metodo) = 'DINHEIRO' THEN v_recebido - round(_valor, 2) ELSE 0 END;

  INSERT INTO public.pdv_pagamentos (
    ordem_servico_id, caixa_id, cliente_id, metodo, momento, status,
    valor, valor_recebido, troco, parcelas, bandeira, nsu, codigo_autorizacao,
    provedor, idempotency_key, confirmado_em, criado_por, tenant_id, metadata
  ) VALUES (
    v_os.id, v_caixa.id, v_os.cliente_id, upper(_metodo), _momento, 'CONFIRMADO',
    round(_valor, 2), v_recebido, v_troco, _parcelas,
    nullif(left(trim(coalesce(_bandeira, '')), 50), ''),
    nullif(left(trim(coalesce(_nsu, '')), 100), ''),
    nullif(left(trim(coalesce(_codigo_autorizacao, '')), 100), ''),
    CASE WHEN upper(_metodo) = 'DINHEIRO' THEN 'MANUAL' ELSE 'TERMINAL_EXTERNO' END,
    _idempotency_key, now(), _criado_por, v_tenant,
    jsonb_build_object('anjolav_payment_fingerprint_v1',v_fingerprint)
  ) RETURNING id,valor,troco,metodo,status
    INTO v_pagamento.id,v_pagamento.valor,v_pagamento.troco,v_pagamento.metodo,v_pagamento.status;

  INSERT INTO public.caixa_movimentacoes (
    caixa_id, tipo, valor, descricao, forma_pagamento, cliente_id,
    ordem_servico_id, pdv_pagamento_id, evento_pagamento, categoria_id, centro_custo_id, tenant_id
  ) VALUES (
    v_caixa.id, 'VENDA', v_pagamento.valor,
    'Recebimento OS ' || v_os.numero,
    v_pagamento.metodo, v_os.cliente_id, v_os.id, v_pagamento.id, 'CONFIRMACAO',
    (SELECT id FROM public.categorias_financeiras WHERE tenant_id=v_os.tenant_id AND nome = CASE WHEN v_os.origem='industrial' THEN 'Venda PDV Industrial' ELSE 'Venda PDV Loja' END AND tipo = 'receita' LIMIT 1),
    (SELECT id FROM public.centros_custo WHERE tenant_id=v_os.tenant_id AND nome = CASE WHEN v_os.origem='industrial' THEN 'Industrial' ELSE 'Loja' END LIMIT 1), v_tenant
  );

  UPDATE public.caixas
  SET valor_vendas = valor_vendas + v_pagamento.valor,
      valor_esperado = valor_esperado + v_pagamento.valor
  WHERE id = v_caixa.id AND tenant_id=v_tenant;

  v_resumo := private.recalcular_pagamento_os(v_os.id);
  RETURN jsonb_build_object(
    'paymentId', v_pagamento.id,
    'paymentStatus', v_pagamento.status,
    'change', v_pagamento.troco
  ) || v_resumo;
END;
$function$
$funcao_dev$;
END $install$;
DO $install$
BEGIN
 EXECUTE $funcao_dev$
CREATE OR REPLACE FUNCTION public.registrar_pagamentos_pdv_lote(_ordem_servico_id uuid, _caixa_id uuid, _momento text, _pagamentos jsonb, _idempotency_key text, _criado_por uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  v_order public.ordens_servico%ROWTYPE;
  v_payment jsonb;
  v_result jsonb;
  v_results jsonb := '[]'::jsonb;
  v_tenant uuid;
  v_area text;
  v_batch_fingerprint text;
  v_legacy_fingerprint text;
  v_existing record;
  v_replay boolean := false;
  v_count integer;
  v_rows integer;
  v_index integer := 0;
  v_first_id uuid;
BEGIN
  v_tenant := private.current_tenant_id();
  IF auth.uid() IS NULL OR _criado_por IS NULL OR auth.uid() IS DISTINCT FROM _criado_por
     OR v_tenant IS NULL THEN
    RAISE EXCEPTION 'Acesso ao pagamento negado' USING ERRCODE='42501';
  END IF;
  IF _idempotency_key IS NULL OR _idempotency_key !~ '^[A-Za-z0-9:._-]{8,180}$'
     OR _ordem_servico_id IS NULL OR _caixa_id IS NULL OR _momento IS NULL
     OR _momento NOT IN ('ENTRADA','RETIRADA') THEN
    RAISE EXCEPTION 'Parâmetros do lote inválidos' USING ERRCODE='22023';
  END IF;
  IF _pagamentos IS NULL OR jsonb_typeof(_pagamentos) <> 'array'
     OR jsonb_array_length(_pagamentos) NOT BETWEEN 2 AND 4 THEN
    RAISE EXCEPTION 'Informe entre duas e quatro formas de pagamento' USING ERRCODE='22023';
  END IF;
  -- The same batch key serializes first; nested calls lock order -> cash -> part key.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('anjolav.batch.v2:'||_idempotency_key,0));
  SELECT o.id,o.tenant_id,o.origem INTO v_order.id,v_order.tenant_id,v_order.origem
    FROM public.ordens_servico o WHERE o.id=_ordem_servico_id AND o.tenant_id=v_tenant FOR UPDATE;
  IF NOT FOUND OR coalesce(v_order.origem,'') NOT IN ('industrial','residencial','loja') THEN
    RAISE EXCEPTION 'Acesso ao pagamento negado' USING ERRCODE='42501';
  END IF;
  v_area := CASE WHEN v_order.origem='loja' THEN 'residencial' ELSE v_order.origem END;
  IF private.has_any_module_access(ARRAY['caixa']::text[]) IS DISTINCT FROM true
     OR private.can_access_area(v_area) IS DISTINCT FROM true
     OR private.pdv_actor_allowed(_criado_por,v_tenant,v_area,ARRAY['caixa']::text[]) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Acesso ao pagamento negado' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.caixas c WHERE c.id=_caixa_id AND c.tenant_id=v_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Acesso ao pagamento negado' USING ERRCODE='42501'; END IF;
  v_batch_fingerprint := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
   pg_catalog.jsonb_build_array('anjolav.batch.v2',v_tenant,_criado_por,_ordem_servico_id,
    _caixa_id,_momento,_pagamentos,_idempotency_key)::text,'UTF8')),'hex');
  v_legacy_fingerprint := md5(jsonb_build_array(_ordem_servico_id,_caixa_id,_momento,_pagamentos,_criado_por)::text);
  SELECT p.id,p.ordem_servico_id,p.caixa_id,p.criado_por,p.metadata INTO v_existing
    FROM public.pdv_pagamentos p WHERE p.tenant_id=v_tenant AND p.idempotency_key=_idempotency_key||':part:0';
  v_replay := FOUND;
  IF v_replay AND (v_existing.ordem_servico_id IS DISTINCT FROM _ordem_servico_id
      OR v_existing.caixa_id IS DISTINCT FROM _caixa_id OR v_existing.criado_por IS DISTINCT FROM _criado_por
      OR v_existing.metadata->>'anjolav_batch_fingerprint_v2' IS DISTINCT FROM v_batch_fingerprint
      OR v_existing.metadata->>'batch_count' IS DISTINCT FROM jsonb_array_length(_pagamentos)::text) THEN
    RAISE EXCEPTION 'Chave de pagamento não pode ser reutilizada' USING ERRCODE='P4A01';
  END IF;
  SELECT count(*) INTO v_count FROM public.pdv_pagamentos p
   WHERE p.tenant_id=v_tenant AND p.ordem_servico_id=_ordem_servico_id
    AND p.idempotency_key IN (SELECT _idempotency_key||':part:'||i::text
      FROM pg_catalog.generate_series(0,jsonb_array_length(_pagamentos)-1) AS i);
  IF (v_replay AND v_count<>jsonb_array_length(_pagamentos)) OR (NOT v_replay AND v_count<>0) THEN
    RAISE EXCEPTION 'Lote incompleto requer revisão' USING ERRCODE='P4A01';
  END IF;
  FOR v_payment IN SELECT value FROM jsonb_array_elements(_pagamentos) LOOP
    IF jsonb_typeof(v_payment) <> 'object' THEN
      RAISE EXCEPTION 'Forma de pagamento inválida' USING ERRCODE='22023';
    END IF;
    v_result := public.registrar_pagamento_pdv(
      _ordem_servico_id,_caixa_id,upper(v_payment->>'metodo'),(v_payment->>'valor')::numeric,
      nullif(v_payment->>'valor_recebido','')::numeric,coalesce((v_payment->>'parcelas')::integer,1),
      v_payment->>'bandeira',v_payment->>'nsu',v_payment->>'codigo_autorizacao',_momento,
      _idempotency_key||':part:'||v_index,_criado_por);
    v_results := v_results || jsonb_build_array(v_result);
    IF v_index=0 THEN v_first_id := (v_result->>'paymentId')::uuid; END IF;
    v_index := v_index+1;
  END LOOP;
  IF NOT v_replay THEN
    UPDATE public.pdv_pagamentos SET metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object(
      'batch_hash',v_legacy_fingerprint,'batch_count',v_index,'anjolav_batch_fingerprint_v2',v_batch_fingerprint)
     WHERE id=v_first_id AND tenant_id=v_tenant AND ordem_servico_id=_ordem_servico_id AND criado_por=_criado_por;
    GET DIAGNOSTICS v_rows=ROW_COUNT;
    IF v_rows<>1 THEN RAISE EXCEPTION 'Não foi possível concluir o lote'; END IF;
  END IF;
  RETURN jsonb_build_object('payments',v_results,'summary',v_result);
END;
$function$
$funcao_dev$;
END $install$;
ALTER FUNCTION private.pdv_actor_allowed(uuid,uuid,text,text[]) OWNER TO anjolav_context_owner;
GRANT EXECUTE ON FUNCTION private.pdv_actor_allowed(uuid,uuid,text,text[]) TO anjolav_pdv_owner;
DO $actor_postflight$
DECLARE expected_acl aclitem[] := ARRAY[format('%I=X/%I','anjolav_context_owner','anjolav_context_owner')::aclitem,format('%I=X/%I','anjolav_pdv_owner','anjolav_context_owner')::aclitem];
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN actor_before b ON b.oid=p.oid
  WHERE pg_get_userbyid(p.proowner)='anjolav_context_owner' AND p.prosecdef=b.prosecdef AND p.proconfig IS NOT DISTINCT FROM b.proconfig
   AND md5(pg_get_functiondef(p.oid))='d3a96eeda8c4a8d5e02e1087e1e64a58'
   AND (SELECT array_agg(a ORDER BY a::text) FROM unnest(p.proacl) a)
    IS NOT DISTINCT FROM (SELECT array_agg(a ORDER BY a::text) FROM unnest(expected_acl) a)
   AND NOT has_function_privilege('anjolav_api',p.oid,'EXECUTE')
   AND has_function_privilege('anjolav_pdv_owner',p.oid,'EXECUTE') IS TRUE)
 THEN RAISE EXCEPTION 'Owner/ACL/definição da autorização divergente'; END IF;
END $actor_postflight$;
DO $batch_postflight$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN original_batch o ON o.oid=p.oid
  WHERE p.proowner=o.proowner AND p.proacl IS NOT DISTINCT FROM o.proacl AND p.proconfig IS NOT DISTINCT FROM o.proconfig
   AND p.prosecdef=o.prosecdef AND md5(pg_get_functiondef(p.oid))='ef948cc1e37dd252e0ddaee19926da95') THEN
  RAISE EXCEPTION 'Lote: corpo, OID, owner, ACL ou configuração divergente'; END IF;
END $batch_postflight$;
DO $postflight$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN original_function o ON o.oid=p.oid
  WHERE p.proowner=o.proowner AND p.proacl IS NOT DISTINCT FROM o.proacl AND p.proconfig IS NOT DISTINCT FROM o.proconfig
   AND p.prosecdef=o.prosecdef AND md5(pg_get_functiondef(p.oid))='32a1ae9fb3051c65114deb0af39558d5') THEN
  RAISE EXCEPTION 'Corpo, OID, owner, ACL ou configuração alterado inesperadamente'; END IF;
 IF EXISTS (SELECT 1 FROM pg_proc p JOIN original_function o ON o.oid=p.oid JOIN pg_namespace n ON n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
  WHERE has_schema_privilege(o.proowner,n.oid,'CREATE')) THEN RAISE EXCEPTION 'CREATE foi concedido ao owner'; END IF;
END $postflight$;
COMMIT;
