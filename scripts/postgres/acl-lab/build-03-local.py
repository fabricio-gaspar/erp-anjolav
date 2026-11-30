#!/usr/bin/env python3
"""Gera SQL de desenvolvimento a partir dos metadados e migration locais; não conecta ao banco."""
import json
import re
from pathlib import Path

root = Path('/private/tmp/anjolav-acl')
functions = json.loads((root / 'origem-177.json').read_text())['functions']
context_names = {'get_my_tenant_context','get_my_security_context','current_tenant_id',
                 'is_tenant_member','is_tenant_admin_member','is_tenant_admin',
                 'admin_mfa_satisfied','is_platform_admin','has_any_module_access','can_access_area'}
context = [f for f in functions if f['name'] in context_names and f['schema'] in ('private','public')]
if len(context) != 10:
    raise SystemExit('Inventário de contexto incompleto.')
names = {'order_attachment_access', 'can_access_delivery_evidence'}
chosen = [f for f in functions if f['schema'] == 'private' and f['name'] in names]
if len(chosen) != 2:
    raise SystemExit('Metadados das duas funções não encontrados de forma inequívoca.')
migration = Path('/private/tmp/anjolav-migracao-trabalho/supabase/migrations/20261122204413_restaurar_rotas_entregas_relatorios.sql').read_text()
match = re.search(r'CREATE OR REPLACE FUNCTION private\.delivery_evidence_path_matches\([\s\S]*?AS \$\$(.*?)\$\$;', migration, re.S)
if match is None or '$expected_body$' in match.group(1):
    raise SystemExit('Definição local de delivery_evidence_path_matches ausente ou ambígua.')
quoted = lambda value: "'" + value.replace("'", "''") + "'"
values = ',\n'.join('  (' + ','.join(quoted(f[k]) for k in ('name','identity_args','definition_md5')) + ')' for f in chosen)

ctxvalues = ',\n'.join('  (' + ','.join(quoted(f[k]) for k in ('schema','name','identity_args','definition_md5')) + ')' for f in context)
sql = r"""\set ON_ERROR_STOP on
-- RASCUNHO EXECUTÁVEL DE LABORATÓRIO: NÃO APLICADO E NÃO TESTADO.
-- Exige 01 e 02 aplicados, no cluster isolado. Nenhuma permissão sobre
-- storage.objects é concedida; a leitura física de arquivos permanece bloqueada.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL standard_conforming_strings=on;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

CREATE TEMP TABLE expected_file_functions
 (name text NOT NULL, args text NOT NULL, md5 text NOT NULL, PRIMARY KEY(name,args)) ON COMMIT DROP;
INSERT INTO expected_file_functions VALUES
__VALUES__;

CREATE TEMP TABLE expected_context
 (schema_name text NOT NULL, name text NOT NULL, args text NOT NULL, md5 text NOT NULL,
  PRIMARY KEY(schema_name,name,args)) ON COMMIT DROP;
INSERT INTO expected_context VALUES
__CONTEXT_VALUES__;

DO $preflight$
DECLARE f record; cnt integer; helper oid;
BEGIN
 IF current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$'
    OR current_setting('anjolav.acl_clone_guard',true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO' THEN
   RAISE EXCEPTION 'Banco ou marcador de clone incorreto';
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_file_scope_owner') THEN
   RAISE EXCEPTION 'Owner de arquivos já existe';
 END IF;
 FOR f IN SELECT unnest(ARRAY['anjolav_acl_quarantine','anjolav_context_owner']) AS name LOOP
   IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=f.name AND NOT rolsuper
       AND NOT rolbypassrls AND NOT rolcanlogin AND NOT rolcreaterole
       AND NOT rolcreatedb AND NOT rolreplication)
      OR EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member WHERE r.rolname=f.name) THEN
     RAISE EXCEPTION 'Owner de etapa anterior ausente ou inseguro: %',f.name;
   END IF;
 END LOOP;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_api' AND NOT rolsuper
     AND NOT rolbypassrls AND NOT rolcanlogin AND NOT rolcreaterole AND NOT rolcreatedb)
    OR NOT pg_has_role('anjolav_api','authenticated','USAGE')
    OR EXISTS (SELECT 1 FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls) AND pg_has_role('anjolav_api',r.oid,'MEMBER')) THEN
   RAISE EXCEPTION 'Papel da API ausente ou inseguro';
 END IF;
 SELECT count(*) INTO cnt FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef;
 IF cnt<>177 THEN RAISE EXCEPTION 'Quantidade de funções privilegiadas divergente: %',cnt; END IF;
 SELECT count(*) INTO cnt FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef
   AND pg_get_userbyid(p.proowner)='anjolav_acl_quarantine'
   AND NOT EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner);
 IF cnt<>167 THEN RAISE EXCEPTION 'Etapa de quarentena divergente: %',cnt; END IF;
 SELECT count(*) INTO cnt FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef
   AND pg_get_userbyid(p.proowner)='anjolav_context_owner';
 IF cnt<>10 THEN RAISE EXCEPTION 'Etapa de contexto divergente: %',cnt; END IF;
 SELECT count(*) INTO cnt FROM expected_context e JOIN pg_namespace n ON n.nspname=e.schema_name
 JOIN pg_proc p ON p.pronamespace=n.oid AND p.proname=e.name
   AND pg_get_function_identity_arguments(p.oid)=e.args AND p.prokind='f' AND p.prosecdef
 WHERE md5(pg_get_functiondef(p.oid))=e.md5 AND pg_get_userbyid(p.proowner)='anjolav_context_owner';
 IF cnt<>10 THEN RAISE EXCEPTION 'Definições de contexto divergentes'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('auth.uid()')
    AND NOT p.prosecdef AND md5(pg_get_functiondef(p.oid))='ea3b41bf29e2ad573067939329aa088e') THEN
   RAISE EXCEPTION 'auth.uid() diverge do inventário da origem';
 END IF;
 SELECT count(*) INTO cnt FROM expected_file_functions e JOIN pg_namespace n ON n.nspname='private'
 JOIN pg_proc p ON p.pronamespace=n.oid AND p.proname=e.name
   AND pg_get_function_identity_arguments(p.oid)=e.args AND p.prokind='f' AND p.prosecdef
 WHERE md5(pg_get_functiondef(p.oid))=e.md5 AND pg_get_userbyid(p.proowner)='anjolav_acl_quarantine';
 IF cnt<>2 THEN RAISE EXCEPTION 'Funções de autorização ausentes ou diferentes da origem'; END IF;

 helper:=to_regprocedure('private.delivery_evidence_path_matches(text,uuid,uuid,uuid,text)');
 IF helper IS NULL OR NOT EXISTS (
   SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
   WHERE p.oid=helper AND NOT p.prosecdef AND p.provolatile='i' AND l.lanname='sql'
     AND p.proconfig @> ARRAY['search_path=public, private, pg_temp']::text[]
     AND p.prosrc=$expected_body$__PATH_BODY__$expected_body$
 ) THEN RAISE EXCEPTION 'Validador de caminho não corresponde à migration local'; END IF;
 IF EXISTS (SELECT 1 FROM pg_proc p
   CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
   WHERE p.oid=helper AND a.grantee<>0 AND a.grantee<>p.proowner) THEN
   RAISE EXCEPTION 'ACL específica prévia do validador requer revisão';
 END IF;

 FOR f IN SELECT * FROM (VALUES
   ('ordens_servico'),('paradas_rota'),('rotas_entrega'),('motoristas'),('funcionarios')) t(name)
 LOOP
   IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='public' AND c.relname=f.name AND c.relkind='r' AND c.relrowsecurity)
      OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        JOIN pg_policy p ON p.polrelid=c.oid WHERE n.nspname='public'
          AND c.relname=f.name AND 0=ANY(p.polroles)) THEN
     RAISE EXCEPTION 'Tabela ausente, sem RLS ou com policy PUBLIC: public.%',f.name;
   END IF;
 END LOOP;
 IF EXISTS (SELECT 1 FROM pg_namespace n
   CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) a
   LEFT JOIN pg_roles r ON r.oid=a.grantee WHERE n.nspname IN ('public','private','auth')
     AND a.privilege_type='CREATE' AND a.grantee<>n.nspowner
     AND (a.grantee=0 OR NOT COALESCE(r.rolsuper,false)))
   OR EXISTS (SELECT 1 FROM pg_namespace n JOIN pg_roles owner ON owner.oid=n.nspowner
      WHERE n.nspname IN ('public','private','auth') AND NOT owner.rolsuper
        AND NOT (owner.rolname='pg_database_owner' AND EXISTS
          (SELECT 1 FROM pg_database db JOIN pg_roles dbowner ON dbowner.oid=db.datdba
           WHERE db.datname=current_database() AND dbowner.rolsuper)))
   OR EXISTS (SELECT 1 FROM pg_namespace n CROSS JOIN pg_roles login_role
      WHERE n.nspname IN ('public','private','auth') AND login_role.rolcanlogin
        AND NOT login_role.rolsuper AND has_schema_privilege(login_role.oid,n.oid,'CREATE')) THEN
   RAISE EXCEPTION 'CREATE ou owner inseguro em schema do search_path';
 END IF;
END
$preflight$;

CREATE ROLE anjolav_file_scope_owner NOLOGIN NOSUPERUSER NOBYPASSRLS
  NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
GRANT USAGE ON SCHEMA public,private,auth TO anjolav_file_scope_owner;
GRANT CREATE ON SCHEMA private TO anjolav_file_scope_owner;
ALTER FUNCTION private.order_attachment_access(text) OWNER TO anjolav_file_scope_owner;
ALTER FUNCTION private.can_access_delivery_evidence(text) OWNER TO anjolav_file_scope_owner;
REVOKE CREATE ON SCHEMA private FROM anjolav_file_scope_owner;

REVOKE ALL ON FUNCTION private.delivery_evidence_path_matches(text,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.delivery_evidence_path_matches(text,uuid,uuid,uuid,text) TO anjolav_file_scope_owner;
GRANT EXECUTE ON FUNCTION auth.uid() TO anjolav_file_scope_owner;
GRANT EXECUTE ON FUNCTION private.current_tenant_id(),private.has_any_module_access(text[]),
  private.can_access_area(text),private.is_tenant_admin(uuid) TO anjolav_file_scope_owner;

-- Apenas colunas consultadas pelas duas funções.
GRANT SELECT (id,tenant_id,origem) ON public.ordens_servico TO anjolav_file_scope_owner;
GRANT SELECT (id,tenant_id,rota_id) ON public.paradas_rota TO anjolav_file_scope_owner;
GRANT SELECT (id,tenant_id,operation_type,motorista_id) ON public.rotas_entrega TO anjolav_file_scope_owner;
GRANT SELECT (id,tenant_id,funcionario_id,ativo) ON public.motoristas TO anjolav_file_scope_owner;
GRANT SELECT (id,tenant_id,user_id,ativo) ON public.funcionarios TO anjolav_file_scope_owner;

-- Todas as linhas lidas são da empresa ativa. A função de entregas exige
-- ainda o funcionário do motorista ser o actor, salvo administrador autorizado.
CREATE POLICY anjolav_file_order_read ON public.ordens_servico FOR SELECT TO anjolav_file_scope_owner
 USING (tenant_id=(SELECT private.current_tenant_id()));
CREATE POLICY anjolav_file_stop_read ON public.paradas_rota FOR SELECT TO anjolav_file_scope_owner
 USING (tenant_id=(SELECT private.current_tenant_id()));
CREATE POLICY anjolav_file_route_read ON public.rotas_entrega FOR SELECT TO anjolav_file_scope_owner
 USING (tenant_id=(SELECT private.current_tenant_id()));
CREATE POLICY anjolav_file_driver_read ON public.motoristas FOR SELECT TO anjolav_file_scope_owner
 USING (tenant_id=(SELECT private.current_tenant_id()));
CREATE POLICY anjolav_file_employee_read ON public.funcionarios FOR SELECT TO anjolav_file_scope_owner
 USING (tenant_id=(SELECT private.current_tenant_id()) AND user_id=(SELECT auth.uid()));

-- A API pode pedir as decisões de autorização, mas não lê as tabelas acima.
GRANT EXECUTE ON FUNCTION private.order_attachment_access(text),
  private.can_access_delivery_evidence(text) TO anjolav_api;

DO $postflight$
DECLARE cnt integer; t record;
BEGIN
 IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member
            WHERE r.rolname IN ('anjolav_file_scope_owner','anjolav_context_owner','anjolav_acl_quarantine'))
   OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_file_scope_owner'
      AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb OR rolreplication))
   OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname IN ('public','private','auth')
      AND has_schema_privilege('anjolav_file_scope_owner',n.oid,'CREATE')) THEN
    RAISE EXCEPTION 'Owner possui privilégios, membership ou CREATE não permitido';
 END IF;
 SELECT count(*) INTO cnt FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef
  AND pg_get_userbyid(p.proowner)='anjolav_acl_quarantine';
 IF cnt<>165 THEN RAISE EXCEPTION 'Esperadas 165 funções em quarentena: %',cnt; END IF;
 SELECT count(*) INTO cnt FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='private' AND p.prokind='f' AND p.prosecdef
   AND pg_get_userbyid(p.proowner)='anjolav_file_scope_owner';
 IF cnt<>2 THEN RAISE EXCEPTION 'Owner de arquivos não possui exatamente duas funções'; END IF;
 IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef
      AND EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0)) THEN
   RAISE EXCEPTION 'EXECUTE PUBLIC em função privilegiada';
 END IF;
 -- Falha se PUBLIC conceder ao owner novo outras tabelas, colunas ou escrita.
 IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname IN ('public','private','auth','storage','app_auth')
    AND c.relkind IN ('r','p','v','m','f') AND (
      has_table_privilege('anjolav_file_scope_owner',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      OR has_any_column_privilege('anjolav_file_scope_owner',c.oid,'INSERT,UPDATE,REFERENCES')
      OR ((n.nspname,c.relname) NOT IN
        (('public','ordens_servico'),('public','paradas_rota'),('public','rotas_entrega'),
         ('public','motoristas'),('public','funcionarios'))
        AND (has_table_privilege('anjolav_file_scope_owner',c.oid,'SELECT')
          OR has_any_column_privilege('anjolav_file_scope_owner',c.oid,'SELECT')))
    )) THEN RAISE EXCEPTION 'Owner de arquivos herdou privilégio fora do escopo'; END IF;
 FOR t IN SELECT * FROM (VALUES
    ('ordens_servico',ARRAY['id','tenant_id','origem']),
    ('paradas_rota',ARRAY['id','tenant_id','rota_id']),
    ('rotas_entrega',ARRAY['id','tenant_id','operation_type','motorista_id']),
    ('motoristas',ARRAY['id','tenant_id','funcionario_id','ativo']),
    ('funcionarios',ARRAY['id','tenant_id','user_id','ativo'])
   ) x(name,allowed)
 LOOP
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    WHERE n.nspname='public' AND c.relname=t.name AND NOT (a.attname=ANY(t.allowed))
      AND has_column_privilege('anjolav_file_scope_owner',c.oid,a.attnum,'SELECT')) THEN
    RAISE EXCEPTION 'SELECT excedente para owner de arquivos: public.%',t.name;
  END IF;
 END LOOP;
END
$postflight$;
COMMIT;
"""
(root / '03-autorizacao-anexos-dev.sql').write_text(sql.replace('__VALUES__',values).replace('__CONTEXT_VALUES__',ctxvalues).replace('__PATH_BODY__',match.group(1)))
