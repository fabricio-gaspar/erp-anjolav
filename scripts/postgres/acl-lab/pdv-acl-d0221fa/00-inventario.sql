\set ON_ERROR_STOP on
-- Apenas catálogo, sem linhas de negócio; não executado por esta entrega.
BEGIN READ ONLY;
SET LOCAL search_path=pg_catalog;
SET LOCAL statement_timeout='15s';
DO $guard$
BEGIN
 IF (current_database()<>'anjolav_dev_proprio' AND current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$')
 OR current_setting('anjolav.pdv_acl_guard',true) IS DISTINCT FROM 'DEV_ISOLADO_PDV_ACL'
 THEN RAISE EXCEPTION 'Banco ou marcador de DEV incorreto'; END IF;
END $guard$;
SELECT current_database(),current_user,current_setting('server_version_num') AS versao;
SELECT rolname,rolcanlogin,rolinherit,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication
 FROM pg_roles WHERE rolname IN ('anjolav_api','anjolav_api_login','authenticated','anjolav_acl_quarantine',
 'anjolav_context_owner','anjolav_pdv_owner','anjolav_file_scope_owner') ORDER BY 1;
SELECT parent.rolname AS role,member.rolname AS member,m.admin_option,m.inherit_option,m.set_option
 FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid JOIN pg_roles member ON member.oid=m.member
 WHERE parent.rolname LIKE 'anjolav_%' OR member.rolname LIKE 'anjolav_%' ORDER BY 1,2;
SELECT n.nspname,c.relname,c.relkind,pg_get_userbyid(c.relowner) AS owner,c.relrowsecurity,c.relforcerowsecurity,c.relacl
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN ('clientes','produtos','ordens_servico','itens_ordem_servico',
 'caixas','pdv_pagamentos','caixa_movimentacoes','lancamentos','itens_lancamento','configuracoes_pagamento_cliente',
 'pdv_capacidades_diarias','pdv_capacidade_configuracoes','pdv_regras_comerciais','configuracoes_gerais',
 'precos_especiais','categorias_financeiras','centros_custo','tenant_memberships','tenants',
 'platform_administrators','tenant_security_settings','area_permissoes','funcionarios','modulo_permissoes') ORDER BY 1,2;
SELECT c.relname,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod) AS type,a.attacl,
 has_column_privilege('anjolav_api',c.oid,a.attnum,'SELECT') AS api_select
 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN ('clientes','produtos','ordens_servico','itens_ordem_servico','caixas')
 AND a.attnum>0 AND NOT a.attisdropped ORDER BY 1,2;
SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check,
 md5(coalesce(qual,'<NULL>')) AS qual_md5 FROM pg_policies
 WHERE schemaname='public' AND tablename IN ('clientes','produtos','ordens_servico','itens_ordem_servico',
 'caixas','pdv_pagamentos','caixa_movimentacoes','lancamentos','itens_lancamento') ORDER BY 1,2,3;
-- Saída é candidata para o manifesto, nunca aprovação automática.
SELECT format('INSERT INTO expected_context_policy VALUES (%L,%L,%L,%L,%L,%L,%L);',
 tablename,policyname,permissive,roles::text,cmd,qual,with_check) AS candidato_manifesto_contexto
 FROM pg_policies WHERE schemaname='public' AND tablename IN ('tenant_memberships','tenants',
 'platform_administrators','tenant_security_settings','area_permissoes','funcionarios','modulo_permissoes')
 ORDER BY tablename,policyname;
SELECT n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) AS args,p.prosecdef,
 pg_get_userbyid(p.proowner) AS owner,r.rolsuper,r.rolbypassrls,p.proacl,p.proconfig,
 md5(pg_get_functiondef(p.oid)) AS definition_md5,pg_get_functiondef(p.oid) AS definition
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner
 WHERE (n.nspname,p.proname) IN (('private','pdv_actor_allowed'),('private','recalcular_pagamento_os'),
 ('private','can_access_order'),('private','guard_linked_pdv_items'),('public','criar_pedido_atendimento_v2'),
 ('public','criar_venda_pdv_com_taxa'),('public','registrar_pagamento_pdv'),('public','registrar_pagamentos_pdv_lote'),
 ('public','dar_baixa_rol_pdv'),('public','registrar_posicao_item_rol')) ORDER BY 1,2,3;
SELECT n.nspname,c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) AS trigger_def,
 pn.nspname AS function_schema,p.proname,pg_get_userbyid(p.proowner) AS function_owner,p.prosecdef,p.proacl,
 md5(pg_get_functiondef(p.oid)) AS function_md5
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
 WHERE n.nspname='public' AND c.relname IN ('ordens_servico','itens_ordem_servico','caixas','pdv_pagamentos',
 'caixa_movimentacoes','lancamentos','itens_lancamento') AND NOT t.tgisinternal ORDER BY 1,2,3;
-- Dependências registradas não cobrem SQL dinâmico ou corpos PL/pgSQL completos.
SELECT pn.nspname,p.proname,pg_get_function_identity_arguments(p.oid) AS args,
 d.refclassid::regclass::text AS dependent_class,d.refobjid,
 pg_describe_object(d.refclassid,d.refobjid,d.refobjsubid) AS dependent_object,d.deptype
 FROM pg_proc p JOIN pg_namespace pn ON pn.oid=p.pronamespace
 JOIN pg_depend d ON d.classid='pg_proc'::regclass AND d.objid=p.oid
 WHERE (pn.nspname,p.proname) IN (('public','criar_pedido_atendimento_v2'),('public','criar_venda_pdv_com_taxa'),
 ('public','registrar_pagamento_pdv'),('public','registrar_pagamentos_pdv_lote'),('public','dar_baixa_rol_pdv'),
 ('public','registrar_posicao_item_rol'),('private','pdv_actor_allowed'),('private','recalcular_pagamento_os'),
 ('private','can_access_order')) ORDER BY 1,2,3,4,5;
COMMIT;
