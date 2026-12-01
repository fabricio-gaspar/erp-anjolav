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
CREATE TEMP TABLE expected_audit(kind text PRIMARY KEY,digest text NOT NULL) ON COMMIT DROP;
INSERT INTO expected_audit VALUES
 ('functions', :'audit_functions'),('relations', :'audit_relations'),('columns', :'audit_columns'),
 ('policies', :'audit_policies'),('triggers', :'audit_triggers'),('constraints', :'audit_constraints'),
 ('indexes', :'audit_indexes'),('roles', :'audit_roles'),('memberships', :'audit_memberships'),
 ('schemas', :'audit_schemas'),('default_acls', :'audit_default_acls'),('extensions', :'audit_extensions'),
 ('dependencies', :'audit_dependencies'),('views', :'audit_views'),('types', :'audit_types'),
 ('operators', :'audit_operators'),('sequences', :'audit_sequences');
CREATE TEMP TABLE observed_audit ON COMMIT DROP AS
WITH facts AS (
 SELECT 'functions'::text AS kind,format('%I.%I(%s)',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)) AS object_key,
  jsonb_build_array(p.prosecdef,pg_get_userbyid(p.proowner),p.proacl::text,p.proconfig::text,md5(pg_get_functiondef(p.oid)))::text AS payload
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND p.prokind IN ('f','p')
 UNION ALL SELECT 'relations',format('%I.%I',n.nspname,c.relname),
  jsonb_build_array(c.relkind,pg_get_userbyid(c.relowner),c.relrowsecurity,c.relforcerowsecurity,c.relacl::text)::text
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f','S')
 UNION ALL SELECT 'columns',format('%I.%I.%I',n.nspname,c.relname,a.attname),
  jsonb_build_array(a.attnum,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attgenerated,a.attacl::text,pg_get_expr(d.adbin,d.adrelid))::text
 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
 WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f') AND a.attnum>0 AND NOT a.attisdropped
 UNION ALL SELECT 'policies',format('%I.%I.%I',schemaname,tablename,policyname),
  jsonb_build_array(permissive,roles::text,cmd,qual,with_check)::text FROM pg_policies WHERE schemaname !~ '^pg_' AND schemaname<>'information_schema'
 UNION ALL SELECT 'triggers',format('%I.%I.%I',n.nspname,c.relname,t.tgname),
  jsonb_build_array(t.tgenabled,pg_get_triggerdef(t.oid),pn.nspname,p.proname,md5(pg_get_functiondef(p.oid)))::text
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
 WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND NOT t.tgisinternal
 UNION ALL SELECT 'constraints',format('%I.%I.%I',n.nspname,c.relname,k.conname),jsonb_build_array(k.contype,k.convalidated,pg_get_constraintdef(k.oid))::text
 FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'indexes',format('%I.%I',schemaname,indexname),jsonb_build_array(tablename,indexdef)::text FROM pg_indexes WHERE schemaname !~ '^pg_' AND schemaname<>'information_schema'
 UNION ALL SELECT 'roles',r.rolname,jsonb_build_array(r.rolsuper,r.rolinherit,r.rolcreaterole,r.rolcreatedb,r.rolcanlogin,r.rolreplication,r.rolbypassrls,r.rolconnlimit,r.rolvaliduntil,r.rolconfig)::text FROM pg_roles r
 UNION ALL SELECT 'memberships',format('%I.%I',p.rolname,m.rolname),jsonb_build_array(pg_get_userbyid(am.grantor),am.admin_option,am.inherit_option,am.set_option)::text
 FROM pg_auth_members am JOIN pg_roles p ON p.oid=am.roleid JOIN pg_roles m ON m.oid=am.member
 UNION ALL SELECT 'schemas',n.nspname,jsonb_build_array(pg_get_userbyid(n.nspowner),n.nspacl::text)::text FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'default_acls',format('%s.%s.%s',pg_get_userbyid(d.defaclrole),coalesce(n.nspname,'<global>'),d.defaclobjtype),jsonb_build_array(d.defaclacl::text)::text
 FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' OR d.defaclnamespace=0
 UNION ALL SELECT 'extensions',e.extname,jsonb_build_array(e.extversion,n.nspname,pg_get_userbyid(e.extowner))::text FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
 UNION ALL SELECT 'views',format('%I.%I',n.nspname,c.relname),jsonb_build_array(pg_get_viewdef(c.oid,true))::text
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('v','m')
 UNION ALL SELECT 'types',format('%I.%I',n.nspname,t.typname),jsonb_build_array(t.typtype,t.typcategory,
  t.typelem::regtype::text,t.typbasetype::regtype::text,t.typnotnull,t.typdefault,pg_get_userbyid(t.typowner),t.typacl::text,
  (SELECT jsonb_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid=t.oid))::text
 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'operators',format('%I.%s(%s,%s)',n.nspname,o.oprname,o.oprleft::regtype::text,o.oprright::regtype::text),
  jsonb_build_array(o.oprresult::regtype::text,o.oprcode::regprocedure::text,pg_get_userbyid(o.oprowner),o.oprcanmerge,o.oprcanhash)::text
 FROM pg_operator o JOIN pg_namespace n ON n.oid=o.oprnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'sequences',format('%I.%I',n.nspname,c.relname),jsonb_build_array(s.seqtypid::regtype::text,
  s.seqstart,s.seqincrement,s.seqmax,s.seqmin,s.seqcache,s.seqcycle)::text
 FROM pg_sequence s JOIN pg_class c ON c.oid=s.seqrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'dependencies',pg_describe_object(d.classid,d.objid,d.objsubid)||' -> '||pg_describe_object(d.refclassid,d.refobjid,d.refobjsubid),
  jsonb_build_array(d.deptype)::text FROM pg_depend d JOIN pg_proc p ON d.classid='pg_proc'::regclass AND d.objid=p.oid
 JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
), categories(kind) AS (VALUES ('functions'),('relations'),('columns'),('policies'),('triggers'),('constraints'),('indexes'),
 ('roles'),('memberships'),('schemas'),('default_acls'),('extensions'),('dependencies'),('views'),('types'),('operators'),('sequences'))
SELECT categories.kind,encode(sha256(convert_to(coalesce(string_agg(
 jsonb_build_array(facts.object_key,facts.payload)::text,E'\n' ORDER BY facts.object_key,facts.payload),''),'UTF8')),'hex') AS digest
 FROM categories LEFT JOIN facts ON facts.kind=categories.kind GROUP BY categories.kind;
DO $audit$
DECLARE diffs integer;
BEGIN
 IF (SELECT count(*) FROM expected_audit)<>17 OR EXISTS (SELECT 1 FROM expected_audit WHERE digest !~ '^[0-9a-f]{64}$')
 THEN RAISE EXCEPTION 'Manifesto de auditoria incompleto: revisão manual obrigatória'; END IF;
 SELECT count(*) INTO diffs FROM ((SELECT * FROM expected_audit EXCEPT SELECT * FROM observed_audit)
  UNION ALL (SELECT * FROM observed_audit EXCEPT SELECT * FROM expected_audit)) d;
 IF diffs<>0 THEN RAISE EXCEPTION 'Catálogo divergente da auditoria (% categorias)',diffs; END IF;
END $audit$;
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
