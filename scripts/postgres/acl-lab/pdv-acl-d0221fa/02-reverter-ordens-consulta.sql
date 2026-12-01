\set ON_ERROR_STOP on
-- Reverte APENAS 01-ordens-consulta.sql, após preservar ACLs e congelar DDL/ACL.
-- SET anjolav.pdv_acl_guard='DEV_ISOLADO_PDV_ACL'; na mesma sessão.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $target$
BEGIN
 IF (current_database()<>'anjolav_dev_proprio' AND current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$')
 OR current_setting('anjolav.pdv_acl_guard',true) IS DISTINCT FROM 'DEV_ISOLADO_PDV_ACL'
 OR current_setting('server_version_num')::integer / 10000<>17 THEN RAISE EXCEPTION 'Banco ou marcador incorreto'; END IF;
END $target$;
LOCK TABLE public.ordens_servico IN ACCESS SHARE MODE;
DO $preflight$
DECLARE cnt integer; unexpected integer;
 wanted CONSTANT text[] := ARRAY['id','tenant_id','cliente_id','numero','created_at','status','status_logistica',
 'entrega_modalidade','data_retirada','data_previsao_entrega','data_entrega','valor_total','valor_pago',
 'status_pagamento','condicao_pagamento','origem'];
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles r JOIN pg_class c ON c.relowner=r.oid
   WHERE c.oid='public.ordens_servico'::regclass AND r.rolname=current_user AND NOT r.rolsuper AND NOT r.rolbypassrls
     AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolreplication)
 OR EXISTS (SELECT 1 FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
     AND pg_has_role(current_user,r.oid,'MEMBER'))
 THEN RAISE EXCEPTION 'Owner/grantor sem privilégios elevados é obrigatório'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_api' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls)
 THEN RAISE EXCEPTION 'Role API ausente ou insegura'; END IF;
 -- Nenhuma ACL SELECT de outro grantor, coluna extra ou grant option para API.
 SELECT count(*),count(*) FILTER (WHERE a.attname<>ALL(wanted) OR acl.is_grantable
  OR acl.grantor<>(SELECT oid FROM pg_roles WHERE rolname=current_user)) INTO cnt,unexpected
 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) acl
 WHERE a.attrelid='public.ordens_servico'::regclass AND a.attnum>0 AND NOT a.attisdropped
  AND acl.grantee=(SELECT oid FROM pg_roles WHERE rolname='anjolav_api') AND acl.privilege_type='SELECT';
 IF cnt<>16 OR unexpected<>0 OR EXISTS (SELECT 1 FROM unnest(wanted) col(name)
   WHERE NOT EXISTS (SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) acl
    WHERE a.attrelid='public.ordens_servico'::regclass AND a.attname=col.name AND a.attnum>0 AND NOT a.attisdropped
      AND acl.grantee=(SELECT oid FROM pg_roles WHERE rolname='anjolav_api') AND acl.privilege_type='SELECT'
      AND NOT acl.is_grantable AND acl.grantor=(SELECT oid FROM pg_roles WHERE rolname=current_user)))
 THEN RAISE EXCEPTION 'ACL divergiu do grant inicial; reversão manual revisada'; END IF;
 IF has_table_privilege('anjolav_api','public.ordens_servico','SELECT') THEN
  RAISE EXCEPTION 'SELECT de tabela herdado impede reversão precisa'; END IF;
END $preflight$;
REVOKE SELECT (id,tenant_id,cliente_id,numero,created_at,status,status_logistica,entrega_modalidade,
 data_retirada,data_previsao_entrega,data_entrega,valor_total,valor_pago,status_pagamento,condicao_pagamento,origem)
 ON public.ordens_servico FROM anjolav_api;
DO $postflight$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) acl
   WHERE a.attrelid='public.ordens_servico'::regclass AND a.attnum>0 AND NOT a.attisdropped
   AND acl.grantee=(SELECT oid FROM pg_roles WHERE rolname='anjolav_api') AND acl.privilege_type='SELECT')
 THEN RAISE EXCEPTION 'Reversão incompleta'; END IF;
END $postflight$;
COMMIT;
