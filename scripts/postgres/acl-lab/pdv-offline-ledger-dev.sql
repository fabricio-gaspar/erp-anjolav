-- Rascunho DEV: não executado. Exige revisão de ownership, policies e ACLs.
-- Não concede privilégios. Aplicação exige aprovação e ambiente isolado.
BEGIN;
DO $guard$
BEGIN
  IF current_database() <> 'anjolav_dev_proprio' AND current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$' THEN
    RAISE EXCEPTION 'Ledger PDV permitido apenas em banco DEV isolado';
  END IF;
  IF to_regclass('private.pdv_offline_operations') IS NOT NULL THEN
    RAISE EXCEPTION 'Ledger já existe: revise a definição e as ACLs antes de prosseguir';
  END IF;
END
$guard$;

CREATE TABLE private.pdv_offline_operations (
  idempotency_key text PRIMARY KEY CHECK (idempotency_key ~ '^[A-Za-z0-9:._-]{8,180}$'),
  tenant_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  area text NOT NULL CHECK (area IN ('residencial', 'industrial')),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  result jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object' AND jsonb_typeof(result->'order') = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.pdv_offline_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.pdv_offline_operations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.pdv_offline_operations FROM PUBLIC, anon, authenticated;
CREATE POLICY pdv_offline_select ON private.pdv_offline_operations FOR SELECT TO anjolav_api
  USING (actor_id = auth.uid() AND tenant_id = private.current_tenant_id()
    AND private.can_access_area(area) AND private.has_any_module_access(ARRAY['caixa']::text[]));
CREATE POLICY pdv_offline_insert ON private.pdv_offline_operations FOR INSERT TO anjolav_api
  WITH CHECK (actor_id = auth.uid() AND tenant_id = private.current_tenant_id()
    AND private.can_access_area(area) AND private.has_any_module_access(ARRAY['caixa']::text[]));
-- São necessários SELECT/INSERT explícitos e USAGE dos schemas/funções para
-- anjolav_api, somente após revisão; não concedidos aqui. Não conceder UPDATE
-- ou DELETE. Verificar privilégios herdados e ownership em separado.
COMMIT;
