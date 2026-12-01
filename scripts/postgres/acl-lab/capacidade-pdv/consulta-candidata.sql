-- Candidato para laboratório descartável. Não inclui role, grants ou policies.
-- Requer revisão de dependências e RLS antes de qualquer instalação DEV.
CREATE OR REPLACE FUNCTION private.pdv_capacity_snapshot(_tenant uuid, _area text, _date date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_limit numeric;
  v_reserved numeric := 0;
  v_owner oid := (SELECT oid FROM pg_roles WHERE rolname='anjolav_capacity_reader');
  v_tables text[] := ARRAY['public.pdv_capacidade_configuracoes','public.pdv_capacidades_diarias',
    'public.ordens_servico','public.itens_ordem_servico','public.clientes'];
  v_table text;
BEGIN
  IF auth.uid() IS NULL OR _tenant IS NULL OR _tenant IS DISTINCT FROM private.current_tenant_id()
    OR _area IS NULL OR _area NOT IN ('residencial','industrial') OR _date IS NULL
    OR NOT coalesce(private.has_any_module_access(ARRAY['caixa']::text[]),false)
    OR NOT coalesce(private.can_access_area(_area),false) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501';
  END IF;
  -- Uma RLS restritiva adicional pode ocultar registros e invalidar a soma.
  -- O predicado integral por empresa deve existir exatamente como revisado.
  FOREACH v_table IN ARRAY v_tables LOOP
    IF NOT coalesce(row_security_active(to_regclass(v_table)),false)
      OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=to_regclass(v_table)
        AND p.polname='capacity_reader_tenant' AND p.polcmd='r' AND p.polpermissive
        AND p.polroles=ARRAY[v_owner]::oid[]
        AND pg_get_expr(p.polqual,p.polrelid)='(tenant_id = private.current_tenant_id())'
        AND p.polwithcheck IS NULL)
      OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=to_regclass(v_table)
        AND NOT p.polpermissive AND p.polcmd IN ('r','*')
        AND (0::oid=ANY(p.polroles) OR v_owner=ANY(p.polroles))) THEN
      RAISE EXCEPTION 'RLS de capacidade indisponível' USING ERRCODE='42501';
    END IF;
  END LOOP;
  SELECT limite_carga INTO v_limit FROM public.pdv_capacidades_diarias
    WHERE tenant_id=_tenant AND area=_area AND data=_date AND ativo;
  IF NOT FOUND THEN
    SELECT limite_carga INTO v_limit FROM public.pdv_capacidade_configuracoes
      WHERE tenant_id=_tenant AND area=_area AND ativo;
  END IF;
  IF v_limit IS NULL THEN
    RETURN jsonb_build_object('configured',false,'limit',NULL,'reserved',0,'available',NULL,'date',_date,'area',_area);
  END IF;
  SELECT coalesce(sum(i.quantidade),0)::numeric(12,3) INTO v_reserved
  FROM public.ordens_servico o
  JOIN public.clientes c ON c.id=o.cliente_id AND c.tenant_id=o.tenant_id
  JOIN public.itens_ordem_servico i ON i.ordem_servico_id=o.id AND i.tenant_id=o.tenant_id
  WHERE o.tenant_id=_tenant AND o.data_previsao_entrega=_date
    AND o.status NOT IN ('cancelada','cancelado')
    AND c.classificacao IN (_area, CASE WHEN _area='residencial' THEN 'domestico' ELSE _area END);
  RETURN jsonb_build_object('configured',true,'limit',v_limit,'reserved',v_reserved,
    'available',greatest(v_limit-v_reserved,0),'date',_date,'area',_area);
END;
$function$;
REVOKE ALL ON FUNCTION private.pdv_capacity_snapshot(uuid,text,date) FROM PUBLIC;
