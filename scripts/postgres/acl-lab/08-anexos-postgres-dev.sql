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
     OR to_regclass('private.anjolav_dev_order_attachments') IS NOT NULL
     OR to_regclass('private.anjolav_dev_attachment_requests') IS NOT NULL
     OR to_regclass('private.anjolav_dev_attachment_resolutions') IS NOT NULL THEN
    RAISE EXCEPTION 'Papéis, RLS ou tabela de destino incompatíveis';
  END IF;
  IF has_schema_privilege('anjolav_api','private','CREATE')
     OR EXISTS (SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
       LEFT JOIN pg_roles r ON r.oid=a.grantee WHERE n.nspname IN ('public','private','auth')
       AND a.privilege_type='CREATE' AND a.grantee<>n.nspowner AND (a.grantee=0 OR NOT coalesce(r.rolsuper,false)))
     OR EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname='anjolav_context_owner' AND
       (r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication))
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_context_owner')
     OR EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member
       WHERE r.rolname='anjolav_context_owner')
     OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE r.rolname='anjolav_context_owner' AND n.nspname IN ('public','private','auth','app_auth','storage')
         AND c.relkind IN ('r','p','v','m','f')) THEN
    RAISE EXCEPTION 'Papel ou schema de contexto inseguro';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES
      ('auth.uid()','ea3b41bf29e2ad573067939329aa088e',false),
      ('private.current_tenant_id()','b89b7ae3e805d8a0df19c4c75f60c2de',true),
      ('private.has_any_module_access(text[])','1e7e54e6e31d05ea1bb45e9c07049cfd',true),
      ('private.can_access_area(text)','51c2b66924596bef78f881cd6e087172',true)
    ) e(sig,digest,definer) LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.sig)
    WHERE p.oid IS NULL OR p.prosecdef IS DISTINCT FROM e.definer
      OR md5(pg_get_functiondef(p.oid)) IS DISTINCT FROM e.digest
      OR (e.definer AND pg_get_userbyid(p.proowner) IS DISTINCT FROM 'anjolav_context_owner')
      OR NOT has_function_privilege('anjolav_api',p.oid,'EXECUTE')
      OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
        WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))
    OR EXISTS (SELECT 1 FROM unnest(ARRAY['id','tenant_id','origem']) col(name)
      WHERE NOT has_column_privilege('anjolav_api','public.ordens_servico',col.name,'SELECT')) THEN
    RAISE EXCEPTION 'Contexto ou SELECT de ordens incompatível';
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
  size_bytes integer GENERATED ALWAYS AS (octet_length(content)) STORED,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$' AND sha256=encode(pg_catalog.sha256(content),'hex')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, request_id),
  UNIQUE (tenant_id, order_id, sha256),
  UNIQUE (tenant_id, order_id, created_by, request_id, id),
  FOREIGN KEY (order_id, tenant_id) REFERENCES public.ordens_servico(id, tenant_id) ON DELETE RESTRICT,
  CHECK (split_part(object_path,'/',1)=tenant_id::text AND split_part(object_path,'/',2)=order_id::text
    AND split_part(object_path,'/',3)=category)
);
-- Append-only reservations and resolutions fence late retries. The API never
-- receives UPDATE/DELETE rights on these tables or on the attachment table.
CREATE TABLE private.anjolav_dev_attachment_requests (
  tenant_id uuid NOT NULL, order_id uuid NOT NULL, created_by uuid NOT NULL, request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, request_id),
  UNIQUE (tenant_id, order_id, created_by, request_id),
  FOREIGN KEY (order_id, tenant_id) REFERENCES public.ordens_servico(id, tenant_id) ON DELETE RESTRICT
);
CREATE INDEX anjolav_dev_attachment_requests_actor_order_idx
  ON private.anjolav_dev_attachment_requests(tenant_id,order_id,created_by,created_at);
CREATE TABLE private.anjolav_dev_attachment_resolutions (
  tenant_id uuid NOT NULL, order_id uuid NOT NULL, created_by uuid NOT NULL, request_id uuid NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('committed','cancelled')),
  attachment_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,request_id),
  FOREIGN KEY (tenant_id,order_id,created_by,request_id)
    REFERENCES private.anjolav_dev_attachment_requests(tenant_id,order_id,created_by,request_id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id,order_id,created_by,request_id,attachment_id)
    REFERENCES private.anjolav_dev_order_attachments(tenant_id,order_id,created_by,request_id,id) ON DELETE RESTRICT,
  CHECK ((outcome='committed' AND attachment_id IS NOT NULL) OR (outcome='cancelled' AND attachment_id IS NULL))
);
ALTER TABLE private.anjolav_dev_order_attachments ADD CONSTRAINT dev_attachment_request_fk
  FOREIGN KEY (tenant_id,order_id,created_by,request_id)
  REFERENCES private.anjolav_dev_attachment_requests(tenant_id,order_id,created_by,request_id) ON DELETE RESTRICT;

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
  AND EXISTS (SELECT 1 FROM private.anjolav_dev_attachment_requests q
    WHERE q.tenant_id=anjolav_dev_order_attachments.tenant_id AND q.order_id=anjolav_dev_order_attachments.order_id
      AND q.created_by=auth.uid() AND q.request_id=anjolav_dev_order_attachments.request_id
      AND NOT EXISTS (SELECT 1 FROM private.anjolav_dev_attachment_resolutions r
        WHERE r.tenant_id=q.tenant_id AND r.request_id=q.request_id))
);
ALTER TABLE private.anjolav_dev_attachment_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.anjolav_dev_attachment_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE private.anjolav_dev_attachment_resolutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.anjolav_dev_attachment_resolutions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON private.anjolav_dev_attachment_requests, private.anjolav_dev_attachment_resolutions FROM PUBLIC, anon, authenticated;
CREATE POLICY dev_requests_select
  ON private.anjolav_dev_attachment_requests FOR SELECT TO anjolav_api USING (
    created_by=auth.uid() AND tenant_id=private.current_tenant_id()
    AND private.has_any_module_access(ARRAY['ordens','producao','caixa']::text[])
    AND EXISTS (SELECT 1 FROM public.ordens_servico o WHERE o.id=anjolav_dev_attachment_requests.order_id
      AND o.tenant_id=anjolav_dev_attachment_requests.tenant_id AND o.tenant_id=private.current_tenant_id()
      AND private.can_access_area(CASE WHEN lower(coalesce(o.origem,'industrial')) IN ('residencial','loja')
        THEN 'residencial' ELSE 'industrial' END))
  );
CREATE POLICY dev_requests_insert
  ON private.anjolav_dev_attachment_requests FOR INSERT TO anjolav_api WITH CHECK (
    created_by=auth.uid() AND tenant_id=private.current_tenant_id()
    AND private.has_any_module_access(ARRAY['ordens','producao','caixa']::text[])
    AND EXISTS (SELECT 1 FROM public.ordens_servico o WHERE o.id=anjolav_dev_attachment_requests.order_id
      AND o.tenant_id=anjolav_dev_attachment_requests.tenant_id AND o.tenant_id=private.current_tenant_id()
      AND private.can_access_area(CASE WHEN lower(coalesce(o.origem,'industrial')) IN ('residencial','loja')
        THEN 'residencial' ELSE 'industrial' END))
  );
CREATE POLICY dev_resolutions_select
  ON private.anjolav_dev_attachment_resolutions FOR SELECT TO anjolav_api USING (
    created_by=auth.uid() AND tenant_id=private.current_tenant_id()
    AND private.has_any_module_access(ARRAY['ordens','producao','caixa']::text[])
    AND EXISTS (SELECT 1 FROM public.ordens_servico o WHERE o.id=anjolav_dev_attachment_resolutions.order_id
      AND o.tenant_id=anjolav_dev_attachment_resolutions.tenant_id AND o.tenant_id=private.current_tenant_id()
      AND private.can_access_area(CASE WHEN lower(coalesce(o.origem,'industrial')) IN ('residencial','loja')
        THEN 'residencial' ELSE 'industrial' END))
  );
CREATE POLICY dev_resolutions_insert
  ON private.anjolav_dev_attachment_resolutions FOR INSERT TO anjolav_api WITH CHECK (
    created_by=auth.uid() AND tenant_id=private.current_tenant_id()
    AND private.has_any_module_access(ARRAY['ordens','producao','caixa']::text[])
    AND EXISTS (SELECT 1 FROM public.ordens_servico o WHERE o.id=anjolav_dev_attachment_resolutions.order_id
      AND o.tenant_id=anjolav_dev_attachment_resolutions.tenant_id AND o.tenant_id=private.current_tenant_id()
      AND private.can_access_area(CASE WHEN lower(coalesce(o.origem,'industrial')) IN ('residencial','loja')
        THEN 'residencial' ELSE 'industrial' END))
    AND ((outcome='committed' AND EXISTS (SELECT 1 FROM private.anjolav_dev_order_attachments a
        WHERE a.tenant_id=anjolav_dev_attachment_resolutions.tenant_id
          AND a.order_id=anjolav_dev_attachment_resolutions.order_id AND a.created_by=auth.uid()
          AND a.request_id=anjolav_dev_attachment_resolutions.request_id AND a.id=anjolav_dev_attachment_resolutions.attachment_id))
      OR (outcome='cancelled' AND NOT EXISTS (SELECT 1 FROM private.anjolav_dev_order_attachments a
        WHERE a.tenant_id=anjolav_dev_attachment_resolutions.tenant_id
          AND a.order_id=anjolav_dev_attachment_resolutions.order_id AND a.created_by=auth.uid()
          AND a.request_id=anjolav_dev_attachment_resolutions.request_id)))
  );
GRANT SELECT, INSERT ON private.anjolav_dev_order_attachments,
  private.anjolav_dev_attachment_requests, private.anjolav_dev_attachment_resolutions TO anjolav_api;
DO $postflight$
BEGIN
 IF (SELECT count(*) FROM pg_class WHERE oid IN ('private.anjolav_dev_order_attachments'::regclass,
      'private.anjolav_dev_attachment_requests'::regclass,'private.anjolav_dev_attachment_resolutions'::regclass)
      AND relrowsecurity AND relforcerowsecurity) <> 3
   OR EXISTS (SELECT 1 FROM pg_class c WHERE c.oid IN ('private.anjolav_dev_order_attachments'::regclass,
       'private.anjolav_dev_attachment_requests'::regclass,'private.anjolav_dev_attachment_resolutions'::regclass)
     AND pg_has_role('anjolav_api',c.relowner,'MEMBER'))
   OR EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
     WHERE c.oid IN ('private.anjolav_dev_order_attachments'::regclass,
        'private.anjolav_dev_attachment_requests'::regclass,'private.anjolav_dev_attachment_resolutions'::regclass)
       AND (a.grantee NOT IN (c.relowner, 'anjolav_api'::regrole::oid)
         OR (a.grantee='anjolav_api'::regrole::oid AND (a.privilege_type NOT IN ('SELECT','INSERT') OR a.is_grantable)))) THEN
  RAISE EXCEPTION 'Owner, ACL ou RLS de anexos inseguro';
 END IF;
END $postflight$;
COMMIT;
