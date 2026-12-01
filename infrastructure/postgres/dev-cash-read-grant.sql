-- DEV: permit the PDV API to read only the register fields used by its queries.
-- The existing tenant/module RLS policy continues to determine visible rows.
BEGIN;

DO $$
BEGIN
  IF current_database() <> 'anjolav_dev_proprio' THEN
    RAISE EXCEPTION 'Esta concessão se aplica somente ao banco anjolav_dev_proprio';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    WHERE c.oid = 'public.caixas'::regclass AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'RLS deve estar habilitada em public.caixas';
  END IF;
END;
$$;

GRANT SELECT (id, tenant_id, status, identificador_caixa, data_abertura)
  ON public.caixas TO anjolav_api;

COMMIT;
