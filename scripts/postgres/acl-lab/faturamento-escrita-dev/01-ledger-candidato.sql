\set ON_ERROR_STOP on
-- CANDIDATO EM QUARENTENA: NÃO APLICADO. Não é uma liberação de escrita.
-- Exige cluster DEV isolado, dados fictícios e marcador definido na MESMA sessão:
-- SET anjolav.acl_clone_guard = 'CLONE_ISOLADO_SEM_PRODUCAO';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
DO $guard$
BEGIN
  IF current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$'
     OR current_setting('anjolav.acl_clone_guard', true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO' THEN
    RAISE EXCEPTION 'Requer clone DEV isolado e marcador de sessão';
  END IF;
  IF to_regnamespace('private') IS NULL OR to_regclass('private.industrial_billing_command_ledger') IS NOT NULL THEN
    RAISE EXCEPTION 'Schema ausente ou ledger existente; revisar sem sobrescrever';
  END IF;
  IF to_regrole('anjolav_api') IS NULL THEN
    RAISE EXCEPTION 'Role da API ausente; revisar antes de criar o ledger';
  END IF;
END
$guard$;

CREATE TABLE private.industrial_billing_command_ledger (
  tenant_id uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN ('issue','receive')),
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9:._-]{8,200}$'),
  actor_id uuid NOT NULL,
  request_payload jsonb NOT NULL CHECK (jsonb_typeof(request_payload) = 'object'),
  result_payload jsonb NOT NULL CHECK (jsonb_typeof(result_payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, operation, idempotency_key)
);
ALTER TABLE private.industrial_billing_command_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.industrial_billing_command_ledger FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.industrial_billing_command_ledger FROM PUBLIC;
DO $acl$
DECLARE
  t oid := 'private.industrial_billing_command_ledger'::regclass;
BEGIN
  -- Default privileges can grant access even when this script grants none.
  IF EXISTS (
    SELECT 1 FROM pg_class c, LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
    WHERE c.oid=t AND a.grantee <> c.relowner
  ) OR EXISTS (
    SELECT 1 FROM pg_class c WHERE c.oid=t AND pg_get_userbyid(c.relowner)='anjolav_api'
  ) OR has_table_privilege('anjolav_api',t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
    RAISE EXCEPTION 'Owner ou privilégios efetivos inesperados; criação revertida';
  END IF;
END
$acl$;
-- Nenhuma policy, grant, owner adicional, função, trigger ou alteração em tabela existente.
-- Mesmo após aplicar no clone, o ledger não é acessível à API até revisão separada.
COMMIT;
