\set ON_ERROR_STOP on
-- Rascunho somente para cluster descartável após revisão. Não modifique a
-- função em quarentena nem as policies existentes. Este bloqueio é intencional.
DO $$ BEGIN RAISE EXCEPTION 'BLOQUEADO: equivalência, RLS e recursão não validadas'; END $$;
BEGIN;
CREATE FUNCTION private.anjolav_can_access_client_invoker_dev(_cliente_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.clientes c
    WHERE c.id = _cliente_id AND c.tenant_id = private.current_tenant_id()
      AND private.can_access_area(c.classificacao)
  )
$function$;
REVOKE ALL ON FUNCTION private.anjolav_can_access_client_invoker_dev(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.anjolav_can_access_client_invoker_dev(uuid) TO anjolav_api;
-- NÃO ALTERA a policy que usa can_access_client. Troca de policy, grants e
-- rollout só podem ser definidos após a comparação e revisão das dependências.
ROLLBACK;
