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
-- Metadados de criação e baixa; nenhuma linha de negócio.
WITH targets(name) AS (VALUES ('clientes'),('produtos'),('ordens_servico'),('itens_ordem_servico'),
 ('caixas'),('pdv_pagamentos'),('caixa_movimentacoes'),('lancamentos'),('itens_lancamento'),
 ('configuracoes_pagamento_cliente'),('pdv_capacidades_diarias'),('pdv_capacidade_configuracoes'),
 ('pdv_regras_comerciais'),('configuracoes_gerais'),('precos_especiais'),('audit_events'),
 ('fidelidade_configuracoes'),('fidelidade_lancamentos'))
SELECT t.name,c.oid IS NOT NULL AS existe,c.relkind,pg_get_userbyid(c.relowner) AS owner,
 c.relrowsecurity,c.relforcerowsecurity,c.relacl FROM targets t LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||t.name) ORDER BY 1;
SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies
 WHERE schemaname='public' AND tablename IN ('clientes','produtos','ordens_servico','itens_ordem_servico',
 'caixas','pdv_pagamentos','caixa_movimentacoes','lancamentos','itens_lancamento','configuracoes_pagamento_cliente',
 'pdv_capacidades_diarias','pdv_capacidade_configuracoes','pdv_regras_comerciais','configuracoes_gerais','precos_especiais',
 'audit_events','fidelidade_configuracoes','fidelidade_lancamentos') ORDER BY 1,2,3;
-- Evidência fornecida para itens_lancamento: expor eventos, condição, função e owner;
-- a consulta não pressupõe que o nome do trigger seja igual ao nome da função.
WITH esperado(item,nome_trigger,assinatura) AS (VALUES
 ('guard_linked_pdv_items',NULL::text,'private.guard_linked_pdv_items()'),
 ('auditar_registro_selecionado','auditar_registro_selecionado',NULL),
 ('enforce_row_tenant','enforce_row_tenant',NULL))
SELECT e.item,t.oid IS NOT NULL AS presente,t.tgname,t.tgenabled,
 (t.tgtype & 4)<>0 AS insert_event,(t.tgtype & 8)<>0 AS delete_event,(t.tgtype & 16)<>0 AS update_event,
 pg_get_triggerdef(t.oid) AS definicao,pg_get_expr(t.tgqual,t.tgrelid) AS condicao_when,
 p.oid::regprocedure AS funcao,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,
 md5(pg_get_functiondef(p.oid)) AS hash,p.proacl
 FROM esperado e LEFT JOIN pg_trigger t ON t.tgrelid=to_regclass('public.itens_lancamento') AND NOT t.tgisinternal
  AND ((e.assinatura IS NOT NULL AND t.tgfoid=to_regprocedure(e.assinatura))
    OR (e.assinatura IS NULL AND t.tgname=e.nome_trigger))
 LEFT JOIN pg_proc p ON p.oid=t.tgfoid ORDER BY e.item,t.tgname;
SELECT c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) AS trigger_def,
 p.oid::regprocedure AS funcao,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,p.proacl,
 md5(pg_get_functiondef(p.oid)) AS hash,pg_get_functiondef(p.oid) AS corpo
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_proc p ON p.oid=t.tgfoid WHERE n.nspname='public' AND NOT t.tgisinternal
  AND c.relname IN ('ordens_servico','itens_ordem_servico','caixas','pdv_pagamentos','caixa_movimentacoes',
  'lancamentos','itens_lancamento','audit_events','fidelidade_lancamentos') ORDER BY 1,2;
SELECT p.oid::regprocedure AS funcao,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,p.proacl,p.proconfig,
 md5(pg_get_functiondef(p.oid)) AS hash,pg_get_functiondef(p.oid) AS corpo
 FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.dar_baixa_rol_pdv(uuid)'),
 to_regprocedure('public.criar_pedido_atendimento_v2(uuid,uuid,date,boolean,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text,date,text,text,text,jsonb,numeric,boolean)'),
 to_regprocedure('public.criar_venda_pdv_com_taxa(uuid,uuid,date,boolean,numeric,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text)'),
 to_regprocedure('private.pdv_actor_allowed(uuid,uuid,text,text[])'),to_regprocedure('private.recalcular_pagamento_os(uuid)'),
 to_regprocedure('private.can_access_order(uuid)')) ORDER BY 1;
-- Dependências registradas: não incluem necessariamente chamadas escritas no corpo PL/pgSQL.
WITH funcs AS (
 SELECT p.oid FROM pg_proc p WHERE p.oid IN
  (to_regprocedure('public.dar_baixa_rol_pdv(uuid)'),
   to_regprocedure('public.criar_pedido_atendimento_v2(uuid,uuid,date,boolean,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text,date,text,text,text,jsonb,numeric,boolean)'),
   to_regprocedure('public.criar_venda_pdv_com_taxa(uuid,uuid,date,boolean,numeric,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text)'),
   to_regprocedure('private.pdv_actor_allowed(uuid,uuid,text,text[])'),to_regprocedure('private.recalcular_pagamento_os(uuid)'),
   to_regprocedure('private.can_access_order(uuid)'))
 UNION SELECT t.tgfoid FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND NOT t.tgisinternal AND c.relname IN ('ordens_servico','itens_ordem_servico','caixas',
   'pdv_pagamentos','caixa_movimentacoes','lancamentos','itens_lancamento','audit_events','fidelidade_lancamentos')
)
SELECT f.oid::regprocedure AS funcao,d.deptype,
 pg_describe_object(d.refclassid,d.refobjid,d.refobjsubid) AS referencia
 FROM funcs f JOIN pg_depend d ON d.classid='pg_proc'::regclass AND d.objid=f.oid
 ORDER BY 1,2,3;
SELECT n.nspname,c.relname,a.attname,a.attacl,r.rolname,
 has_column_privilege(r.oid,c.oid,a.attnum,'SELECT') AS pode_ler,
 has_column_privilege(r.oid,c.oid,a.attnum,'INSERT') AS pode_inserir,
 has_column_privilege(r.oid,c.oid,a.attnum,'UPDATE') AS pode_atualizar
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
 JOIN pg_roles r ON r.rolname IN ('anjolav_api','anjolav_pdv_owner','anjolav_pdv_baixa_owner','anjolav_acl_quarantine')
 WHERE n.nspname='public' AND c.relname IN ('ordens_servico','itens_ordem_servico','pdv_pagamentos','lancamentos','itens_lancamento')
 ORDER BY r.rolname,c.relname,a.attnum;
ROLLBACK;
