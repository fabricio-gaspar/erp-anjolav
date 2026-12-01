\set ON_ERROR_STOP on
SELECT set_config('anjolav.replay_admin_guard','LOCAL_DESCARTAVEL_REPLAY',false);
SELECT set_config('anjolav.replay_admin_system_id', :'lab_system_id',false);
BEGIN READ ONLY;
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
-- Somente catálogos e verificação de privilégios efetivos. Saída pode revelar metadados.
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
