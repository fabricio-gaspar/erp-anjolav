from pathlib import Path
import hashlib
out=Path(__file__).resolve().parent
root=out.parent
old=(root/'original-definicao.txt').read_text(); new=(root/'corrigida-definicao.txt').read_text()
oldhash='4db725fe108e77452d80e1c2e18fd802';newhash=(root/'corrigida-md5.txt').read_text().strip()
sig='public.registrar_pagamento_pdv(uuid,uuid,text,numeric,numeric,integer,text,text,text,text,text,uuid)'
batch_old=(out/'batch-original-definicao.txt').read_text()
batch_new=(out/'batch-corrigida-definicao.txt').read_text()
batch_oldhash='aa9b77fad20000a0486579c70695c1a9'
batch_newhash=(out/'batch-corrigida-md5.txt').read_text().strip()
for body, expected in ((old,oldhash),(new,newhash),(batch_old,batch_oldhash),(batch_new,batch_newhash)):
 if hashlib.md5(body.encode()).hexdigest()!=expected:
  raise SystemExit('Definição local divergente de seu hash; nenhuma geração realizada')
batch_sig='public.registrar_pagamentos_pdv_lote(uuid,uuid,text,jsonb,text,uuid)'
facts=f'''WITH facts AS (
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
'''
hashes=facts+'''SELECT categories.kind,encode(sha256(convert_to(coalesce(string_agg(
 jsonb_build_array(facts.object_key,facts.payload)::text,E'\\n' ORDER BY facts.object_key,facts.payload),''),'UTF8')),'hex') AS digest
 FROM categories LEFT JOIN facts ON facts.kind=categories.kind GROUP BY categories.kind'''
# The bootstrap query binds execution to the local runner's new system identifier.
header='''\\set ON_ERROR_STOP on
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
'''
inventory=header.replace('BEGIN;\nSET LOCAL','BEGIN READ ONLY;\nSET LOCAL',1)+'''-- Somente catálogos. Proteja a saída de metadados; não contém registros de negócio.
'''+facts+'''SELECT kind,object_key,payload FROM facts ORDER BY kind,object_key;
SELECT n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) AS args,
 pg_get_functiondef(p.oid) AS definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND p.prokind IN ('f','p')
 ORDER BY 1,2,3;
'''+'''SELECT format('%s %s',kind,digest) AS candidato_revisao FROM (
'''+hashes+''') h ORDER BY kind;
ROLLBACK;
'''
(out/'00-inventario.sql').write_text(inventory)
manifest=out/'01-manifesto-auditoria.txt'
if not manifest.exists():
 manifest.write_text("# VAZIO: preencha manualmente as 17 linhas tipo digest após auditoria completa.\n")
common=header+'''CREATE TEMP TABLE expected_audit(kind text PRIMARY KEY,digest text NOT NULL) ON COMMIT DROP;
INSERT INTO expected_audit VALUES
 ('functions', :'audit_functions'),('relations', :'audit_relations'),('columns', :'audit_columns'),
 ('policies', :'audit_policies'),('triggers', :'audit_triggers'),('constraints', :'audit_constraints'),
 ('indexes', :'audit_indexes'),('roles', :'audit_roles'),('memberships', :'audit_memberships'),
 ('schemas', :'audit_schemas'),('default_acls', :'audit_default_acls'),('extensions', :'audit_extensions'),
 ('dependencies', :'audit_dependencies'),('views', :'audit_views'),('types', :'audit_types'),
 ('operators', :'audit_operators'),('sequences', :'audit_sequences');
CREATE TEMP TABLE observed_audit ON COMMIT DROP AS
'''+hashes+''';
DO $audit$
DECLARE diffs integer;
BEGIN
 IF (SELECT count(*) FROM expected_audit)<>17 OR EXISTS (SELECT 1 FROM expected_audit WHERE digest !~ '^[0-9a-f]{64}$')
 THEN RAISE EXCEPTION 'Manifesto de auditoria incompleto: revisão manual obrigatória'; END IF;
 SELECT count(*) INTO diffs FROM ((SELECT * FROM expected_audit EXCEPT SELECT * FROM observed_audit)
  UNION ALL (SELECT * FROM observed_audit EXCEPT SELECT * FROM expected_audit)) d;
 IF diffs<>0 THEN RAISE EXCEPTION 'Catálogo divergente da auditoria (% categorias)',diffs; END IF;
END $audit$;
'''
def guard(expected):
 return f'''DO $preflight$
DECLARE p record; rel record;
BEGIN
 SELECT q.oid,q.proowner,q.proacl,q.proconfig,q.prosecdef,md5(pg_get_functiondef(q.oid)) AS digest
 INTO p FROM pg_proc q WHERE q.oid=to_regprocedure('{sig}');
 IF p.oid IS NULL OR p.prosecdef IS DISTINCT FROM true OR p.digest IS DISTINCT FROM '{expected}'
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
 FROM pg_proc WHERE oid=to_regprocedure('{sig}');
'''
def install(defn): return 'DO $install$\nBEGIN\n EXECUTE $funcao_dev$\n'+defn+'$funcao_dev$;\nEND $install$;\n'
def post(expected):
 return f'''DO $postflight$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN original_function o ON o.oid=p.oid
  WHERE p.proowner=o.proowner AND p.proacl IS NOT DISTINCT FROM o.proacl AND p.proconfig IS NOT DISTINCT FROM o.proconfig
   AND p.prosecdef=o.prosecdef AND md5(pg_get_functiondef(p.oid))='{expected}') THEN
  RAISE EXCEPTION 'Corpo, OID, owner, ACL ou configuração alterado inesperadamente'; END IF;
 IF EXISTS (SELECT 1 FROM pg_proc p JOIN original_function o ON o.oid=p.oid JOIN pg_namespace n ON n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
  WHERE has_schema_privilege(o.proowner,n.oid,'CREATE')) THEN RAISE EXCEPTION 'CREATE foi concedido ao owner'; END IF;
END $postflight$;
COMMIT;
'''
def batch_guard(expected):
 return f'''DO $batch_preflight$
DECLARE p record; single_owner oid;
BEGIN
 SELECT q.oid,q.proowner,q.proacl,q.proconfig,q.prosecdef,md5(pg_get_functiondef(q.oid)) AS digest
  INTO p FROM pg_proc q WHERE q.oid=to_regprocedure('{batch_sig}');
 SELECT proowner INTO single_owner FROM pg_proc WHERE oid=to_regprocedure('{sig}');
 IF p.oid IS NULL OR p.prosecdef IS DISTINCT FROM true OR p.digest IS DISTINCT FROM '{expected}'
  OR p.proowner IS DISTINCT FROM single_owner THEN
  RAISE EXCEPTION 'Lote divergente ou owners das funções de pagamento diferentes'; END IF;
 -- O owner comum já foi validado pelo preflight da função individual.
 IF EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner)
 THEN RAISE EXCEPTION 'Lote exposto: EXECUTE deve permanecer somente no owner'; END IF;
END $batch_preflight$;
CREATE TEMP TABLE original_batch ON COMMIT DROP AS SELECT oid,proowner,proacl,proconfig,prosecdef
 FROM pg_proc WHERE oid=to_regprocedure('{batch_sig}');
'''
def batch_post(expected):
 return f'''DO $batch_postflight$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN original_batch o ON o.oid=p.oid
  WHERE p.proowner=o.proowner AND p.proacl IS NOT DISTINCT FROM o.proacl AND p.proconfig IS NOT DISTINCT FROM o.proconfig
   AND p.prosecdef=o.prosecdef AND md5(pg_get_functiondef(p.oid))='{expected}') THEN
  RAISE EXCEPTION 'Lote: corpo, OID, owner, ACL ou configuração divergente'; END IF;
END $batch_postflight$;
'''
# post() includes COMMIT: verify both before that single commit.
(out/'02-aplicar-como-postgres.sql').write_text(common+guard(oldhash)+batch_guard(batch_oldhash)
 +install(new)+install(batch_new)+batch_post(batch_newhash)+post(newhash))
rollback=common+guard(newhash)+batch_guard(batch_newhash)+'''DO $rollback_guard$
BEGIN
 IF current_setting('anjolav.replay_admin_rollback',true) IS DISTINCT FROM 'REPLAY_ANTIGO_INSEGURO_CONTINUARA_SEM_EXECUTE'
 THEN RAISE EXCEPTION 'Reversão exige marcador específico e bloqueio de todos os chamadores'; END IF;
END $rollback_guard$;
'''+install(batch_old)+install(old)+batch_post(batch_oldhash)+post(oldhash)
(out/'03-reverter-como-postgres.sql').write_text(rollback)
print('SQL administrativo das duas funções preparado; manifesto existente preservado.')

actor_sig='private.pdv_actor_allowed(uuid,uuid,text,text[])'
actor_hash='d3a96eeda8c4a8d5e02e1087e1e64a58'
def actor_preflight(forward):
 source='anjolav_acl_quarantine' if forward else 'anjolav_context_owner'
 acl="ARRAY[format('%I=X/%I','anjolav_acl_quarantine','anjolav_acl_quarantine')::aclitem]" if forward else "ARRAY[format('%I=X/%I','anjolav_context_owner','anjolav_context_owner')::aclitem,format('%I=X/%I','anjolav_pdv_owner','anjolav_context_owner')::aclitem]"
 return f'''DO $actor_preflight$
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
  FROM pg_proc q WHERE q.oid=to_regprocedure('{actor_sig}');
 expected_acl := {acl};
 IF p.oid IS NULL OR p.prosecdef IS DISTINCT FROM true OR p.digest IS DISTINCT FROM '{actor_hash}'
  OR p.proowner IS DISTINCT FROM (SELECT oid FROM pg_roles WHERE rolname='{source}')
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
CREATE TEMP TABLE actor_before ON COMMIT DROP AS SELECT oid,proconfig,prosecdef FROM pg_proc WHERE oid=to_regprocedure('{actor_sig}');
'''
def actor_post(owner,include_pdv):
 acl="ARRAY[format('%I=X/%I','anjolav_context_owner','anjolav_context_owner')::aclitem,format('%I=X/%I','anjolav_pdv_owner','anjolav_context_owner')::aclitem]" if include_pdv else "ARRAY[format('%I=X/%I','anjolav_acl_quarantine','anjolav_acl_quarantine')::aclitem]"
 return f'''DO $actor_postflight$
DECLARE expected_acl aclitem[] := {acl};
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN actor_before b ON b.oid=p.oid
  WHERE pg_get_userbyid(p.proowner)='{owner}' AND p.prosecdef=b.prosecdef AND p.proconfig IS NOT DISTINCT FROM b.proconfig
   AND md5(pg_get_functiondef(p.oid))='{actor_hash}'
   AND (SELECT array_agg(a ORDER BY a::text) FROM unnest(p.proacl) a)
    IS NOT DISTINCT FROM (SELECT array_agg(a ORDER BY a::text) FROM unnest(expected_acl) a)
   AND NOT has_function_privilege('anjolav_api',p.oid,'EXECUTE')
   AND has_function_privilege('anjolav_pdv_owner',p.oid,'EXECUTE') IS {'TRUE' if include_pdv else 'FALSE'})
 THEN RAISE EXCEPTION 'Owner/ACL/definição da autorização divergente'; END IF;
END $actor_postflight$;
COMMIT;
'''
(out/'04-ator-conceder.sql').write_text(common+actor_preflight(True)+f'''ALTER FUNCTION {actor_sig} OWNER TO anjolav_context_owner;
GRANT EXECUTE ON FUNCTION {actor_sig} TO anjolav_pdv_owner;
'''+actor_post('anjolav_context_owner',True))
(out/'05-ator-reverter.sql').write_text(common+actor_preflight(False)+f'''REVOKE EXECUTE ON FUNCTION {actor_sig} FROM anjolav_pdv_owner;
ALTER FUNCTION {actor_sig} OWNER TO anjolav_acl_quarantine;
'''+actor_post('anjolav_acl_quarantine',False))

matrix=header.replace('BEGIN;\nSET LOCAL','BEGIN READ ONLY;\nSET LOCAL',1)+'''-- Somente catálogos e verificação de privilégios efetivos. Saída pode revelar metadados.
SELECT expected.name, r.oid IS NOT NULL AS existe, r.rolcanlogin, r.rolsuper, r.rolbypassrls,
 r.rolcreaterole,r.rolcreatedb,r.rolreplication
FROM (VALUES ('anjolav_context_owner'),('anjolav_pdv_owner'),('anjolav_acl_quarantine'),('anjolav_api')) expected(name)
LEFT JOIN pg_roles r ON r.rolname=expected.name ORDER BY expected.name;
WITH target(name) AS (VALUES ('tenant_memberships'),('tenants'),('funcionarios'),('modulo_permissoes'),
 ('area_permissoes'),('ordens_servico'),('caixas'),('pdv_pagamentos'),('caixa_movimentacoes'),
 ('categorias_financeiras'),('centros_custo'),('audit_events'),('fidelidade_configuracoes'),('fidelidade_lancamentos'))
SELECT t.name, c.oid IS NOT NULL AS existe,pg_get_userbyid(c.relowner) AS owner,c.relrowsecurity,c.relforcerowsecurity,c.relacl
FROM target t LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||t.name) ORDER BY t.name;
WITH target(name) AS (VALUES ('tenant_memberships'),('tenants'),('funcionarios'),('modulo_permissoes'),
 ('area_permissoes'),('ordens_servico'),('caixas'),('pdv_pagamentos'),('caixa_movimentacoes'),
 ('categorias_financeiras'),('centros_custo'),('audit_events'),('fidelidade_configuracoes'),('fidelidade_lancamentos'))
SELECT r.rolname,t.name,a.attname,a.attacl,
 has_column_privilege(r.oid,c.oid,a.attnum,'SELECT') AS pode_ler,
 has_column_privilege(r.oid,c.oid,a.attnum,'INSERT') AS pode_inserir,
 has_column_privilege(r.oid,c.oid,a.attnum,'UPDATE') AS pode_atualizar,
 has_table_privilege(r.oid,c.oid,'DELETE') AS pode_excluir
FROM target t JOIN pg_class c ON c.oid=to_regclass('public.'||t.name)
JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
JOIN pg_roles r ON r.rolname IN ('anjolav_context_owner','anjolav_pdv_owner','anjolav_api')
ORDER BY r.rolname,t.name,a.attnum;
SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies
WHERE schemaname='public' AND tablename IN ('tenant_memberships','tenants','funcionarios','modulo_permissoes','area_permissoes',
 'ordens_servico','caixas','pdv_pagamentos','caixa_movimentacoes','categorias_financeiras','centros_custo',
 'audit_events','fidelidade_configuracoes','fidelidade_lancamentos') ORDER BY tablename,policyname;
SELECT c.relname AS tabela,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) AS trigger_def,
 n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) AS args,pg_get_userbyid(p.proowner) AS owner,
 p.prosecdef,p.proacl,md5(pg_get_functiondef(p.oid)) AS digest
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace cn ON cn.oid=c.relnamespace
 JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE cn.nspname='public' AND c.relname IN ('ordens_servico','caixas','pdv_pagamentos','caixa_movimentacoes') AND NOT t.tgisinternal
ORDER BY c.relname,t.tgname;
SELECT p.oid::regprocedure AS funcao,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,p.proacl,p.proconfig,
 md5(pg_get_functiondef(p.oid)) AS digest
FROM pg_proc p WHERE p.oid IN (to_regprocedure('private.pdv_actor_allowed(uuid,uuid,text,text[])'),
 to_regprocedure('private.recalcular_pagamento_os(uuid)'),to_regprocedure('public.registrar_pagamento_pdv(uuid,uuid,text,numeric,numeric,integer,text,text,text,text,text,uuid)'),
 to_regprocedure('public.registrar_pagamentos_pdv_lote(uuid,uuid,text,jsonb,text,uuid)')) ORDER BY 1;
ROLLBACK;
'''
(out/'06-matriz-permissoes.sql').write_text(matrix)

# Reference policies are compiled by PostgreSQL in temporary tables with the
# same column names as stage 02; compare deparsed expression trees, rather
# than accepting a name or an operator-provided digest as evidence.
policy_reference='''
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
'''
context_and_surface='''DO $context_surface$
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
  OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.proowner=ctx AND pg_get_functiondef(p.oid) ~* '\\mpdv_actor_allowed\\M')
 THEN RAISE EXCEPTION 'Conjunto de funções do contexto divergente'; END IF;
 -- SECURITY DEFINER bodies use these schemas in their search paths. A role
 -- capable of CREATE there could shadow names used in a privileged function.
 IF EXISTS (SELECT 1 FROM pg_roles r CROSS JOIN pg_namespace n
  WHERE r.rolname<>'postgres' AND r.rolname !~ '^pg_' AND n.nspname IN ('public','private','auth')
   AND has_schema_privilege(r.oid,n.oid,'CREATE')) THEN
  RAISE EXCEPTION 'Schema de função privilegiada gravável por outro papel'; END IF;
END $context_surface$;
'''
# No manifest approval gate: the output records the catalog, and security
# conditions are checked as predicates before an atomic, quarantined change.
actor_post_no_commit=actor_post('anjolav_context_owner',True).replace('COMMIT;\n','')
controlled=(header+context_and_surface+policy_reference+guard(oldhash)+batch_guard(batch_oldhash)
 +actor_preflight(True)+install(new)+install(batch_new)
 +f'''ALTER FUNCTION {actor_sig} OWNER TO anjolav_context_owner;
GRANT EXECUTE ON FUNCTION {actor_sig} TO anjolav_pdv_owner;
'''+actor_post_no_commit+batch_post(batch_newhash)+post(newhash))
(out/'07-aplicar-controlado.sql').write_text(controlled)
context_surface_rollback=context_and_surface.replace("(SELECT count(*) FROM pg_proc WHERE proowner=ctx)<>10", "(SELECT count(*) FROM pg_proc WHERE proowner=ctx)<>11").replace("WHERE p.proowner=ctx AND pg_get_functiondef(p.oid) ~*", "WHERE p.proowner=ctx AND p.oid<>to_regprocedure('private.pdv_actor_allowed(uuid,uuid,text,text[])') AND pg_get_functiondef(p.oid) ~*")
actor_rollback_post=actor_post('anjolav_acl_quarantine',False).replace('COMMIT;\n','')
controlled_rollback=(header+context_surface_rollback+policy_reference+guard(newhash)+batch_guard(batch_newhash)
 +actor_preflight(False)+f'''REVOKE EXECUTE ON FUNCTION {actor_sig} FROM anjolav_pdv_owner;
ALTER FUNCTION {actor_sig} OWNER TO anjolav_acl_quarantine;
'''+install(batch_old)+install(old)+actor_rollback_post+batch_post(batch_oldhash)+post(oldhash))
(out/'08-reverter-controlado.sql').write_text(controlled_rollback)
# The older individually-invoked actor migrations must enforce the same
# semantic policy and callable-surface checks as the combined path.
(out/'04-ator-conceder.sql').write_text(common+context_and_surface+policy_reference+actor_preflight(True)+f'''ALTER FUNCTION {actor_sig} OWNER TO anjolav_context_owner;
GRANT EXECUTE ON FUNCTION {actor_sig} TO anjolav_pdv_owner;
'''+actor_post('anjolav_context_owner',True))
(out/'05-ator-reverter.sql').write_text(common+context_surface_rollback+policy_reference+actor_preflight(False)+f'''REVOKE EXECUTE ON FUNCTION {actor_sig} FROM anjolav_pdv_owner;
ALTER FUNCTION {actor_sig} OWNER TO anjolav_acl_quarantine;
'''+actor_post('anjolav_acl_quarantine',False))
