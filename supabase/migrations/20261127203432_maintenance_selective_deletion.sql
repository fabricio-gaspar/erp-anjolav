-- Keep bulk/table-wide operations disabled. This routine works only on IDs
-- chosen explicitly in Maintenance, within a single authorized tenant.
CREATE OR REPLACE FUNCTION private.excluir_registros_manutencao(
  _empresa_id uuid,
  _tipo text,
  _ids uuid[],
  _confirmacao text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_tenant uuid := private.current_tenant_id();
  v_id uuid;
  v_modulo text;
  v_rol public.ordens_servico%ROWTYPE;
  v_orcamento public.orcamentos%ROWTYPE;
  v_agendamento public.agendamentos%ROWTYPE;
  v_producao_registrada boolean;
  v_referencia text;
  v_operacao public.operation_type;
  v_total integer := 0;
BEGIN
  IF auth.uid() IS NULL OR v_tenant IS NULL OR _empresa_id IS DISTINCT FROM v_tenant
     OR NOT COALESCE(private.is_tenant_admin(v_tenant), false)
     OR NOT COALESCE(private.can_access_area('central'), false)
     OR NOT COALESCE(private.has_any_module_access(ARRAY['configuracoes']), false) THEN
    RAISE EXCEPTION 'A exclusão exige acesso administrativo à empresa ativa e sessão validada.'
      USING ERRCODE = '42501';
  END IF;

  v_modulo := CASE _tipo
    WHEN 'clientes' THEN 'clientes'
    WHEN 'ordens_servico' THEN 'ordens'
    WHEN 'orcamentos' THEN 'ordens'
    WHEN 'agendamentos' THEN 'agenda'
  END;
  IF v_modulo IS NULL THEN
    RAISE EXCEPTION 'Tipo de registro indisponível para exclusão em Manutenção.' USING ERRCODE = '22023';
  END IF;
  IF NOT COALESCE(private.has_any_module_access(ARRAY[v_modulo]), false) THEN
    RAISE EXCEPTION 'Seu perfil não tem acesso ao módulo deste registro.' USING ERRCODE = '42501';
  END IF;

  IF _confirmacao IS DISTINCT FROM 'EXCLUIR'
     OR COALESCE(cardinality(_ids), 0) NOT BETWEEN 1 AND 50
     OR array_ndims(_ids) <> 1
     OR array_position(_ids, NULL::uuid) IS NOT NULL THEN
    RAISE EXCEPTION 'Selecione de 1 a 50 registros e confirme digitando EXCLUIR.' USING ERRCODE = '22023';
  END IF;

  FOR v_id IN SELECT DISTINCT id FROM unnest(_ids) AS selecionados(id) ORDER BY id LOOP
    IF _tipo = 'clientes' THEN
      PERFORM public.excluir_cliente_sem_historico(v_id);
      v_total := v_total + 1;
      CONTINUE;
    END IF;

    IF _tipo = 'ordens_servico' THEN
      SELECT o.* INTO v_rol
      FROM public.ordens_servico AS o
      WHERE o.id = v_id AND o.tenant_id = v_tenant
      FOR UPDATE;
      IF NOT FOUND OR NOT COALESCE(private.can_access_order(v_id), false) THEN
        RAISE EXCEPTION 'Um dos ROLs selecionados não está acessível. Atualize a consulta.'
          USING ERRCODE = 'P0002';
      END IF;

      v_producao_registrada := false;
      IF to_regclass('public.producao_operacoes') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS (
          SELECT 1 FROM public.producao_operacoes WHERE tenant_id = $1 AND ordens_servico_ids @> ARRAY[$2]
        )' INTO v_producao_registrada USING v_tenant, v_id;
      END IF;

      IF v_producao_registrada OR v_rol.agendamento_id IS NOT NULL
         OR v_rol.status NOT IN ('retirada', 'cancelada') OR v_rol.data_entrega IS NOT NULL
         OR v_rol.status_pagamento IS DISTINCT FROM 'pendente' OR COALESCE(v_rol.valor_pago, 0) <> 0
         OR COALESCE(v_rol.pago_na_entrada, false)
         OR v_rol.status_logistica NOT IN ('nao_iniciada', 'aguardando_coleta', 'cancelada')
         OR EXISTS (SELECT 1 FROM public.pdv_pagamentos WHERE ordem_servico_id = v_id)
         OR EXISTS (SELECT 1 FROM public.caixa_movimentacoes WHERE ordem_servico_id = v_id)
         OR EXISTS (SELECT 1 FROM public.pdv_credit_ledger WHERE order_id = v_id)
         OR EXISTS (SELECT 1 FROM public.fidelidade_lancamentos WHERE ordem_servico_id = v_id)
         OR EXISTS (
           SELECT 1 FROM public.lancamentos
           WHERE ordem_servico_id = v_id OR (
             ordem_servico_id IS NULL AND tenant_id = v_tenant
             AND cliente_id = v_rol.cliente_id AND numero_rol = v_rol.numero
           )
         )
         OR EXISTS (SELECT 1 FROM public.lancamentos_cliente WHERE ordem_servico_id = v_id)
         OR EXISTS (SELECT 1 FROM public.mensagens_log WHERE ordem_servico_id = v_id)
         OR EXISTS (SELECT 1 FROM public.notificacoes_enviadas WHERE ordem_servico_id = v_id)
         OR EXISTS (SELECT 1 FROM public.entregas_pedido WHERE ordem_servico_id = v_id)
         OR EXISTS (SELECT 1 FROM public.paradas_rota WHERE ordem_servico_id = v_id)
         OR EXISTS (SELECT 1 FROM public.lotes_ordens WHERE ordem_servico_id = v_id)
         OR EXISTS (SELECT 1 FROM public.qualidade_movimentos WHERE ordem_servico_id = v_id)
         OR EXISTS (SELECT 1 FROM public.ordem_anexos WHERE ordem_servico_id = v_id)
         OR EXISTS (
           SELECT 1 FROM public.itens_ordem_servico WHERE ordem_servico_id = v_id
             AND (NULLIF(btrim(posicao_prateleira), '') IS NOT NULL OR COALESCE(quantidade_entregue, 0) > 0)
         )
         OR EXISTS (
           SELECT 1 FROM public.historico_producao WHERE ordem_servico_id = v_id
             AND (etapa_anterior, etapa_nova) IS DISTINCT FROM ('retirada', 'cancelada')
         ) THEN
        RAISE EXCEPTION 'O ROL % tem pagamento, comunicação ou histórico operacional vinculado. Use Consultar ROLs para tratar o pedido.', v_rol.numero
          USING ERRCODE = '55000';
      END IF;

      DELETE FROM public.ordens_servico WHERE id = v_id AND tenant_id = v_tenant;
      -- Existing triggers audit the ROL and its items.
      v_total := v_total + 1;
      CONTINUE;
    END IF;

    IF _tipo = 'orcamentos' THEN
      SELECT o.* INTO v_orcamento
      FROM public.orcamentos AS o
      WHERE o.id = v_id AND o.tenant_id = v_tenant
      FOR UPDATE;
      IF NOT FOUND OR NOT COALESCE(private.can_access_area(v_orcamento.area_operacao), false)
         OR NOT COALESCE(private.can_access_client(v_orcamento.cliente_id), false) THEN
        RAISE EXCEPTION 'Um dos orçamentos selecionados não está acessível. Atualize a consulta.'
          USING ERRCODE = 'P0002';
      END IF;
      IF v_orcamento.status NOT IN ('rascunho', 'aberto', 'cancelado') THEN
        RAISE EXCEPTION 'O orçamento % está em uma etapa que impede a exclusão.', v_orcamento.codigo
          USING ERRCODE = '55000';
      END IF;

      v_operacao := CASE v_orcamento.area_operacao WHEN 'industrial'
        THEN 'industrial'::public.operation_type ELSE 'domestico'::public.operation_type END;
      v_referencia := v_orcamento.codigo;
      DELETE FROM public.orcamentos WHERE id = v_id AND tenant_id = v_tenant;
    ELSE
      SELECT a.* INTO v_agendamento
      FROM public.agendamentos AS a
      WHERE a.id = v_id AND a.tenant_id = v_tenant
      FOR UPDATE;
      IF NOT FOUND OR NOT COALESCE(private.can_access_area(
        CASE v_agendamento.operation_type WHEN 'domestico' THEN 'residencial' ELSE v_agendamento.operation_type::text END
      ), false) OR NOT COALESCE(private.can_access_client(v_agendamento.cliente_id), false) THEN
        RAISE EXCEPTION 'Um dos agendamentos selecionados não está acessível. Atualize a consulta.'
          USING ERRCODE = 'P0002';
      END IF;
      IF COALESCE(v_agendamento.status, '') NOT IN ('agendado', 'cancelado')
         OR COALESCE(v_agendamento.recorrente, false) OR COALESCE(v_agendamento.gerado_por_configuracao_cliente, false)
         OR EXISTS (SELECT 1 FROM public.ordens_servico WHERE agendamento_id = v_id)
         OR EXISTS (SELECT 1 FROM public.paradas_rota WHERE agendamento_id = v_id) THEN
        RAISE EXCEPTION 'Um dos agendamentos está confirmado, é recorrente ou possui ROL ou rota vinculada. Confira o registro em Agenda.'
          USING ERRCODE = '55000';
      END IF;

      v_operacao := v_agendamento.operation_type;
      v_referencia := v_agendamento.data::text;
      DELETE FROM public.agendamentos WHERE id = v_id AND tenant_id = v_tenant;
    END IF;

    INSERT INTO public.audit_events (
      tenant_id, actor_id, action, entity_schema, entity_table, entity_id, old_data, operation_type
    ) VALUES (
      v_tenant, auth.uid(), 'DELETE', 'public', _tipo, v_id::text,
      jsonb_build_object('origem', 'manutencao', 'referencia', v_referencia), v_operacao
    );
    v_total := v_total + 1;
  END LOOP;

  RETURN v_total;
END;
$function$;

REVOKE ALL ON FUNCTION private.excluir_registros_manutencao(uuid, text, uuid[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.excluir_registros_manutencao(uuid, text, uuid[], text) TO authenticated;

CREATE OR REPLACE FUNCTION public.excluir_registros_manutencao(
  _empresa_id uuid,
  _tipo text,
  _ids uuid[],
  _confirmacao text
)
RETURNS integer
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.excluir_registros_manutencao(_empresa_id, _tipo, _ids, _confirmacao);
$function$;

REVOKE ALL ON FUNCTION public.excluir_registros_manutencao(uuid, text, uuid[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.excluir_registros_manutencao(uuid, text, uuid[], text) TO authenticated;
