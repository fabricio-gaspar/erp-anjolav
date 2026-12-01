\set ON_ERROR_STOP on
-- CANDIDATO DEV: clone sintético ou banco DEV próprio, com marcador.
-- Não executar em VPS/MAIN; não altera storage.objects nem funções legadas.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
DO $guard$
BEGIN
  IF (current_database() <> 'anjolav_dev_proprio' AND current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$')
     OR current_setting('anjolav.acl_clone_guard', true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO'
     OR current_setting('server_version_num')::integer / 10000 <> 17 THEN
    RAISE EXCEPTION 'Banco DEV ou clone e marcador obrigatórios';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname='anjolav_api' AND NOT r.rolcanlogin
       AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication))
     OR EXISTS (SELECT 1 FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls)
       AND pg_has_role('anjolav_api',r.oid,'MEMBER'))
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid='public.ordens_servico'::regclass
       AND c.relrowsecurity AND NOT pg_has_role('anjolav_api',c.relowner,'MEMBER'))
     OR to_regclass('private.anjolav_dev_order_attachments') IS NOT NULL THEN
    RAISE EXCEPTION 'Papéis, RLS ou tabela de destino incompatíveis';
  END IF;
END $guard$;

CREATE TABLE private.anjolav_dev_order_attachments (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  order_id uuid NOT NULL,
  created_by uuid NOT NULL,
  request_id uuid NOT NULL,
  request_fingerprint text NOT NULL CHECK (request_fingerprint ~ '^[0-9a-f]{64}$'),
  category text NOT NULL CHECK (category IN ('recebimento','avaria','qualidade','documento','outro')),
  filename text NOT NULL CHECK (char_length(filename) BETWEEN 1 AND 180),
  description text CHECK (char_length(description) <= 2000),
  object_path text NOT NULL UNIQUE,
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp','application/pdf')),
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 8388608),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, request_id),
  FOREIGN KEY (order_id, tenant_id) REFERENCES public.ordens_servico(id, tenant_id) ON DELETE RESTRICT,
  CHECK (split_part(object_path,'/',1)=tenant_id::text AND split_part(object_path,'/',2)=order_id::text
    AND split_part(object_path,'/',3)=category)
);
CREATE INDEX anjolav_dev_attachments_order_idx ON private.anjolav_dev_order_attachments
  (tenant_id, order_id, created_at DESC, id DESC);
ALTER TABLE private.anjolav_dev_order_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.anjolav_dev_order_attachments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON private.anjolav_dev_order_attachments FROM PUBLIC, anon, authenticated;

-- Existing order RLS remains in force inside this invoker policy. The context
-- functions must be the audited isolated definitions before this is applied.
CREATE POLICY dev_attachment_read ON private.anjolav_dev_order_attachments FOR SELECT TO anjolav_api USING (
  auth.uid() IS NOT NULL AND tenant_id=private.current_tenant_id()
  AND private.has_any_module_access(ARRAY['ordens','producao','caixa']::text[])
  AND EXISTS (SELECT 1 FROM public.ordens_servico o
    WHERE o.id=anjolav_dev_order_attachments.order_id AND o.tenant_id=anjolav_dev_order_attachments.tenant_id
      AND o.tenant_id=private.current_tenant_id()
      AND private.can_access_area(CASE WHEN lower(coalesce(o.origem,'industrial')) IN ('residencial','loja')
        THEN 'residencial' ELSE 'industrial' END))
);
CREATE POLICY dev_attachment_insert ON private.anjolav_dev_order_attachments FOR INSERT TO anjolav_api WITH CHECK (
  auth.uid() IS NOT NULL AND created_by=auth.uid() AND tenant_id=private.current_tenant_id()
  AND private.has_any_module_access(ARRAY['ordens','producao','caixa']::text[])
  AND EXISTS (SELECT 1 FROM public.ordens_servico o
    WHERE o.id=anjolav_dev_order_attachments.order_id AND o.tenant_id=anjolav_dev_order_attachments.tenant_id
      AND o.tenant_id=private.current_tenant_id()
      AND private.can_access_area(CASE WHEN lower(coalesce(o.origem,'industrial')) IN ('residencial','loja')
        THEN 'residencial' ELSE 'industrial' END))
);
GRANT SELECT, INSERT ON private.anjolav_dev_order_attachments TO anjolav_api;
DO $postflight$
BEGIN
 IF NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='private.anjolav_dev_order_attachments'::regclass)
   OR EXISTS (SELECT 1 FROM pg_class c WHERE c.oid='private.anjolav_dev_order_attachments'::regclass
     AND pg_has_role('anjolav_api',c.relowner,'MEMBER'))
   OR EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
     WHERE c.oid='private.anjolav_dev_order_attachments'::regclass
       AND a.grantee NOT IN (c.relowner, 'anjolav_api'::regrole::oid)) THEN
  RAISE EXCEPTION 'Owner, ACL ou RLS de anexos inseguro';
 END IF;
END $postflight$;
COMMIT;
