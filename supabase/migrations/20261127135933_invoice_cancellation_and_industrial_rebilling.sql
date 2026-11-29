-- The original close locks the ROL for consistency. A billing-only profile
-- has no direct UPDATE policy on orders, so authorize and execute the
-- existing close through an explicit tenant and operation boundary.
ALTER FUNCTION public.fechar_faturamento_rols(text,uuid,date,date,uuid[],text,text) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.fechar_faturamento_rols(text,uuid,date,date,uuid[],text,text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.fechar_faturamento_rols(
  _area text, _cliente_id uuid, _periodo_inicio date, _periodo_fim date,
  _lancamento_ids uuid[], _idempotency_key text, _observacao text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_tenant uuid := private.current_tenant_id();
BEGIN
  IF auth.uid() IS NULL OR v_tenant IS NULL OR _area IS NULL
    OR _area NOT IN ('central', 'residencial', 'industrial')
    OR NOT coalesce(private.can_access_area(_area), false)
    OR NOT coalesce(private.has_any_module_access(ARRAY['faturamento']), false)
    OR NOT coalesce(private.can_access_client(_cliente_id), false) THEN
    RAISE EXCEPTION 'Sem permissão para fechar o faturamento desta operação' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(_lancamento_ids) AS requested(id)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.lancamentos l
      JOIN public.ordens_servico o ON o.id = l.ordem_servico_id AND o.tenant_id = l.tenant_id
      WHERE l.id = requested.id AND l.tenant_id = v_tenant
        AND l.cliente_id = _cliente_id AND o.cliente_id = _cliente_id
        AND private.can_access_order(o.id)
        AND (o.operation_type IS NULL OR private.can_access_area(o.operation_type::text))
        AND (_area = 'central' OR o.operation_type IS NULL
          OR o.operation_type::text = CASE _area WHEN 'residencial' THEN 'domestico' ELSE _area END)
    )
  ) THEN
    RAISE EXCEPTION 'Um ou mais ROLs estão fora do faturamento autorizado' USING ERRCODE = '42501';
  END IF;
  RETURN private.fechar_faturamento_rols(_area, _cliente_id, _periodo_inicio, _periodo_fim,
    _lancamento_ids, _idempotency_key, _observacao);
END;
$$;

REVOKE ALL ON FUNCTION public.fechar_faturamento_rols(text,uuid,date,date,uuid[],text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fechar_faturamento_rols(text,uuid,date,date,uuid[],text,text) TO authenticated;

-- Preserve the invoice and its historical links when releasing ROLs for billing.
ALTER TABLE public.faturas
  ADD COLUMN IF NOT EXISTS cancelado_em timestamptz,
  ADD COLUMN IF NOT EXISTS cancelado_por uuid,
  ADD COLUMN IF NOT EXISTS cancelamento_motivo text;

CREATE FUNCTION private.guard_invoice_cancellation_metadata()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF current_user = 'authenticated' AND (
    NEW.cancelado_em IS DISTINCT FROM OLD.cancelado_em OR
    NEW.cancelado_por IS DISTINCT FROM OLD.cancelado_por OR
    NEW.cancelamento_motivo IS DISTINCT FROM OLD.cancelamento_motivo OR
    (OLD.status = 'cancelado' AND NEW IS DISTINCT FROM OLD)) THEN
    RAISE EXCEPTION 'Faturas canceladas são mantidas como histórico';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.guard_invoice_cancellation_metadata() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_invoice_cancellation_metadata BEFORE UPDATE ON public.faturas
  FOR EACH ROW EXECUTE FUNCTION private.guard_invoice_cancellation_metadata();

CREATE TABLE private.invoice_revision_commands (
  tenant_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  command text NOT NULL CHECK (command IN ('cancel', 'rebill')),
  idempotency_key text NOT NULL,
  request jsonb NOT NULL,
  result jsonb NOT NULL,
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, invoice_id, command),
  UNIQUE (tenant_id, command, idempotency_key),
  FOREIGN KEY (invoice_id, tenant_id) REFERENCES public.faturas (id, tenant_id) ON DELETE RESTRICT
);
ALTER TABLE private.invoice_revision_commands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.invoice_revision_commands FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.check_invoice_revision_scope(invoice public.faturas)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR invoice.id IS NULL OR
    invoice.tenant_id IS DISTINCT FROM private.current_tenant_id() OR
    NOT coalesce(private.has_any_module_access(ARRAY['faturamento']), false) OR
    NOT coalesce(private.can_access_client(invoice.cliente_id), false) OR
    invoice.operation_type IS NULL OR
    NOT coalesce(private.can_access_area(invoice.operation_type::text), false) THEN
    RAISE EXCEPTION 'Fatura indisponível para este perfil ou operação' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.check_invoice_revision_scope(public.faturas) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.check_invoice_revision_finance(invoice public.faturas)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF invoice.valor_pago > 0 OR invoice.status_pagamento IN ('parcial', 'pago') OR invoice.status = 'pago'
    OR EXISTS (
      SELECT 1 FROM public.fatura_pagamentos receipt
      WHERE receipt.tenant_id = invoice.tenant_id AND receipt.fatura_id = invoice.id
    ) THEN
    RAISE EXCEPTION 'Regularize os recebimentos da fatura antes de continuar';
  END IF;
  IF invoice.asaas_charge_id IS NOT NULL OR invoice.boleto_url IS NOT NULL OR invoice.pix_qr_code IS NOT NULL
    OR invoice.pix_copia_cola IS NOT NULL OR invoice.boleto_linha_digitavel IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM public.asaas_charges charge
      WHERE charge.tenant_id = invoice.tenant_id AND charge.external_reference LIKE 'fatura:' || invoice.id::text || ':%'
    ) THEN
    RAISE EXCEPTION 'Regularize a cobrança vinculada antes de continuar';
  END IF;
  IF invoice.status = 'nota_emitida' OR invoice.nfse_status IN ('processando','autorizada','erro_temporario')
    OR invoice.numero_nf IS NOT NULL OR invoice.chave_acesso IS NOT NULL OR invoice.data_emissao_nf IS NOT NULL
    OR invoice.protocolo_nfse IS NOT NULL OR EXISTS (
      SELECT 1 FROM public.nfse_documentos document
      WHERE document.tenant_id = invoice.tenant_id AND document.fatura_id = invoice.id
        AND document.status NOT IN ('validada', 'aguardando_configuracao', 'rejeitada', 'cancelada')
    ) THEN
    RAISE EXCEPTION 'Regularize o documento fiscal vinculado antes de continuar';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.check_invoice_revision_finance(public.faturas) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.cancelar_fatura(
  _fatura_id uuid, _motivo text, _versao_esperada integer, _idempotency_key text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_tenant uuid := private.current_tenant_id();
  v_invoice public.faturas%ROWTYPE;
  v_prior private.invoice_revision_commands%ROWTYPE;
  v_reason text := trim(coalesce(_motivo, ''));
  v_request jsonb := jsonb_build_object('id', _fatura_id, 'motivo', v_reason, 'versao', _versao_esperada);
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR v_tenant IS NULL THEN
    RAISE EXCEPTION 'Sessão ou empresa inválida' USING ERRCODE = '42501';
  END IF;
  IF length(v_reason) NOT BETWEEN 5 AND 500 OR _versao_esperada IS NULL OR _versao_esperada < 0
    OR _idempotency_key IS NULL OR _idempotency_key !~ '^[A-Za-z0-9:._-]{8,200}$' THEN
    RAISE EXCEPTION 'Informe um motivo de 5 a 500 caracteres e atualize a fatura';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_tenant::text || ':invoice-cancel:' || _idempotency_key, 0));
  SELECT * INTO v_invoice FROM public.faturas WHERE id = _fatura_id AND tenant_id = v_tenant FOR UPDATE;
  PERFORM private.check_invoice_revision_scope(v_invoice);

  SELECT * INTO v_prior FROM private.invoice_revision_commands
  WHERE tenant_id = v_tenant AND command = 'cancel' AND idempotency_key = _idempotency_key;
  IF FOUND THEN
    IF v_prior.request <> v_request THEN RAISE EXCEPTION 'Chave já usada com outros dados'; END IF;
    RETURN v_prior.result || jsonb_build_object('idempotent', true);
  END IF;
  IF v_invoice.status = 'cancelado' OR v_invoice.status_pagamento = 'cancelado' THEN
    RAISE EXCEPTION 'A fatura já foi cancelada';
  END IF;
  IF v_invoice.versao_financeira <> _versao_esperada THEN
    RAISE EXCEPTION 'A fatura mudou. Atualize a consulta e tente novamente';
  END IF;
  PERFORM private.check_invoice_revision_finance(v_invoice);

  PERFORM 1 FROM public.lancamentos l
  WHERE l.tenant_id = v_tenant AND l.fatura_id = _fatura_id
  ORDER BY l.id FOR UPDATE;

  INSERT INTO public.lancamentos_fatura (tenant_id, lancamento_id, fatura_id)
  SELECT v_tenant, l.id, _fatura_id FROM public.lancamentos l
  WHERE l.tenant_id = v_tenant AND l.fatura_id = _fatura_id
  ON CONFLICT (lancamento_id, fatura_id) DO NOTHING;

  UPDATE public.lancamentos l
  SET fatura_id = NULL, status = CASE WHEN l.status = 'faturado' THEN 'pendente' ELSE l.status END
  WHERE l.tenant_id = v_tenant AND l.fatura_id = _fatura_id;

  UPDATE public.faturas SET status = 'cancelado', status_pagamento = 'cancelado',
    versao_financeira = versao_financeira + 1, cancelado_em = now(),
    cancelado_por = auth.uid(), cancelamento_motivo = v_reason
  WHERE id = _fatura_id AND tenant_id = v_tenant RETURNING * INTO v_invoice;

  v_result := jsonb_build_object('id', _fatura_id, 'status', v_invoice.status, 'statusPagamento', v_invoice.status_pagamento,
    'valor', v_invoice.valor_total, 'valorPago', v_invoice.valor_pago, 'saldo', 0,
    'versao', v_invoice.versao_financeira, 'idempotent', false);
  INSERT INTO private.invoice_revision_commands
    (tenant_id, invoice_id, command, idempotency_key, request, result, actor_id)
  VALUES (v_tenant, _fatura_id, 'cancel', _idempotency_key, v_request, v_result, auth.uid());
  RETURN v_result;
END;
$$;

CREATE FUNCTION public.obter_previa_refaturamento_industrial(_fatura_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_invoice public.faturas%ROWTYPE;
  v_locked_replacement uuid;
  v_origins jsonb;
  v_eligible boolean;
  v_current_total numeric;
  v_reasons text[] := ARRAY[]::text[];
BEGIN
  SELECT * INTO v_invoice FROM public.faturas WHERE id = _fatura_id AND tenant_id = private.current_tenant_id();
  PERFORM private.check_invoice_revision_scope(v_invoice);

  SELECT (result ->> 'faturaSubstitutaId')::uuid INTO v_locked_replacement
  FROM private.invoice_revision_commands
  WHERE tenant_id = v_invoice.tenant_id AND invoice_id = _fatura_id AND command = 'rebill';

  IF v_invoice.operation_type <> 'industrial' OR v_invoice.status <> 'cancelado' OR v_invoice.status_pagamento <> 'cancelado' THEN
    v_reasons := array_append(v_reasons, 'Somente uma fatura industrial cancelada pode ser refaturada');
  END IF;
  IF v_locked_replacement IS NOT NULL THEN
    v_reasons := array_append(v_reasons, 'Esta fatura já tem uma substituta registrada');
  END IF;
  BEGIN
    PERFORM private.check_invoice_revision_finance(v_invoice);
  EXCEPTION WHEN raise_exception THEN
    v_reasons := array_append(v_reasons, SQLERRM);
  END;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', l.id, 'numero', coalesce(o.numero, l.numero_rol, l.id::text),
      'data', coalesce(o.data_retirada, l.data_lancamento, v_invoice.periodo_inicio),
      'status', l.status, 'valor', l.valor_total,
      'versao', floor(extract(epoch FROM l.updated_at) * 1000),
      'faturaAtualId', l.fatura_id, 'itens', items.data
    ) ORDER BY l.id), '[]'::jsonb), coalesce(sum(l.valor_total), 0),
    coalesce(bool_and(coalesce(o.id IS NOT NULL AND o.operation_type = 'industrial'
      AND o.cliente_id = v_invoice.cliente_id AND o.status <> 'cancelada'
      AND o.data_retirada BETWEEN v_invoice.periodo_inicio AND v_invoice.periodo_fim
      AND o.condicao_pagamento = 'faturado' AND coalesce(o.valor_pago, 0) = 0
      AND coalesce(o.status_pagamento, '') NOT IN ('pago','parcial')
      AND l.operation_type = 'industrial' AND l.status = 'pendente' AND l.fatura_id IS NULL
      AND l.valor_total > 0 AND l.valor_total = o.valor_total
      AND items.count > 0 AND items.total = l.valor_total, false)), false)
  INTO v_origins, v_current_total, v_eligible
  FROM public.lancamentos_fatura link
  JOIN public.lancamentos l ON l.id = link.lancamento_id AND l.tenant_id = link.tenant_id
    AND l.cliente_id = v_invoice.cliente_id
  LEFT JOIN public.ordens_servico o ON o.id = l.ordem_servico_id AND o.tenant_id = l.tenant_id
  CROSS JOIN LATERAL (
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'descricao', i.produto_nome,
      'quantidade', i.quantidade, 'unidade', coalesce(i.unidade, 'peça'),
      'valorUnitario', i.preco_unitario, 'valorTotal', i.subtotal) ORDER BY i.id), '[]'::jsonb) AS data,
      count(*) AS count, round(sum(i.subtotal), 2) AS total
    FROM public.itens_lancamento i WHERE i.tenant_id = l.tenant_id AND i.lancamento_id = l.id
  ) items
  WHERE link.tenant_id = v_invoice.tenant_id AND link.fatura_id = _fatura_id;

  IF NOT v_eligible OR jsonb_array_length(v_origins) <> (
    SELECT count(*) FROM public.lancamentos_fatura
    WHERE tenant_id = v_invoice.tenant_id AND fatura_id = _fatura_id
  ) THEN
    v_reasons := array_append(v_reasons, 'Um ou mais ROLs estão indisponíveis ou com valores divergentes');
  END IF;
  RETURN jsonb_build_object('elegivel', cardinality(v_reasons) = 0,
    'motivosBloqueio', v_reasons, 'fatura', jsonb_build_object(
    'id', _fatura_id, 'clienteId', v_invoice.cliente_id, 'periodoInicio', v_invoice.periodo_inicio,
    'periodoFim', v_invoice.periodo_fim, 'valorOriginal', v_invoice.valor_total,
    'motivoCancelamento', v_invoice.cancelamento_motivo, 'substitutaId', v_locked_replacement),
    'origens', v_origins, 'valorAtual', v_current_total, 'podeAjustar', cardinality(v_reasons) = 0
      AND private.has_any_module_access(ARRAY['alterar_condicoes_comerciais']),
    'revisao', md5(v_origins::text));
END;
$$;

CREATE FUNCTION public.refaturar_fatura_industrial(
  _fatura_cancelada_id uuid, _motivo text, _ajustes jsonb, _idempotency_key text, _revisao text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_tenant uuid := private.current_tenant_id();
  v_invoice public.faturas%ROWTYPE;
  v_prior private.invoice_revision_commands%ROWTYPE;
  v_reason text := trim(coalesce(_motivo, ''));
  v_request jsonb := jsonb_build_object('id', _fatura_cancelada_id, 'motivo', v_reason, 'ajustes', _ajustes, 'revisao', _revisao);
  v_preview jsonb;
  v_result jsonb;
  v_adjustment jsonb;
  v_adjustments jsonb := '[]'::jsonb;
  v_ids uuid[];
  v_seen uuid[] := ARRAY[]::uuid[];
  v_origin_id uuid;
  v_origin jsonb;
  v_delta numeric;
  v_delta_total numeric := 0;
  v_total numeric;
  v_replacement_id uuid;
BEGIN
  IF auth.uid() IS NULL OR v_tenant IS NULL THEN
    RAISE EXCEPTION 'Sessão ou empresa inválida' USING ERRCODE = '42501';
  END IF;
  IF length(v_reason) NOT BETWEEN 5 AND 500 OR _idempotency_key IS NULL
    OR _idempotency_key !~ '^[A-Za-z0-9:._-]{8,200}$' OR _revisao IS NULL OR _revisao !~ '^[a-f0-9]{32}$'
    OR jsonb_typeof(_ajustes) IS DISTINCT FROM 'array' OR octet_length(_ajustes::text) > 160000 THEN
    RAISE EXCEPTION 'Revise os ajustes e informe um motivo de 5 a 500 caracteres';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_tenant::text || ':invoice-rebill:' || _idempotency_key, 0));
  SELECT * INTO v_invoice FROM public.faturas
  WHERE id = _fatura_cancelada_id AND tenant_id = v_tenant FOR UPDATE;
  PERFORM private.check_invoice_revision_scope(v_invoice);
  SELECT * INTO v_prior FROM private.invoice_revision_commands
  WHERE tenant_id = v_tenant AND command = 'rebill' AND idempotency_key = _idempotency_key;
  IF FOUND THEN
    IF v_prior.request <> v_request THEN RAISE EXCEPTION 'Chave já usada com outros dados'; END IF;
    RETURN v_prior.result || jsonb_build_object('idempotent', true);
  END IF;

  -- Same row order as regular billing. A concurrent close or edit is rechecked below.
  PERFORM 1 FROM public.lancamentos_fatura link
  JOIN public.lancamentos l ON l.id = link.lancamento_id AND l.tenant_id = link.tenant_id
  JOIN public.ordens_servico o ON o.id = l.ordem_servico_id AND o.tenant_id = l.tenant_id
  WHERE link.tenant_id = v_tenant AND link.fatura_id = _fatura_cancelada_id
  ORDER BY l.id FOR UPDATE OF l, o;

  v_preview := public.obter_previa_refaturamento_industrial(_fatura_cancelada_id);
  IF NOT (v_preview ->> 'elegivel')::boolean THEN
    RAISE EXCEPTION '%', v_preview -> 'motivosBloqueio' ->> 0;
  END IF;
  IF _revisao <> v_preview ->> 'revisao' THEN
    RAISE EXCEPTION 'Os ROLs mudaram após a prévia. Reabra a fatura para conferir os valores';
  END IF;
  SELECT array_agg((entry->>'id')::uuid ORDER BY entry->>'id') INTO v_ids
  FROM jsonb_array_elements(v_preview->'origens') entry;
  IF jsonb_array_length(_ajustes) > 0 AND NOT (v_preview->>'podeAjustar')::boolean THEN
    RAISE EXCEPTION 'Seu perfil não permite ajustar valores no refaturamento' USING ERRCODE = '42501';
  END IF;
  IF jsonb_array_length(_ajustes) > cardinality(v_ids) THEN
    RAISE EXCEPTION 'Informe um único ajuste por ROL';
  END IF;

  FOR v_adjustment IN SELECT value FROM jsonb_array_elements(_ajustes) LOOP
    IF jsonb_typeof(v_adjustment->'valorAjuste') IS DISTINCT FROM 'number'
      OR length(trim(coalesce(v_adjustment->>'motivo', ''))) NOT BETWEEN 5 AND 500 THEN
      RAISE EXCEPTION 'Valor ou justificativa de ajuste inválidos';
    END IF;
    v_origin_id := (v_adjustment->>'lancamentoId')::uuid;
    v_delta := (v_adjustment->>'valorAjuste')::numeric;
    SELECT item INTO v_origin FROM jsonb_array_elements(v_preview->'origens') item WHERE item->>'id' = v_origin_id::text;
    IF NOT FOUND OR v_origin_id = ANY(v_seen) OR v_delta = 0 OR v_delta <> round(v_delta, 2)
      OR abs(v_delta) > 9999999999.99 OR (v_origin->>'valor')::numeric + v_delta < 0 THEN
      RAISE EXCEPTION 'Ajuste duplicado, fora da fatura ou com valor inválido';
    END IF;
    v_seen := array_append(v_seen, v_origin_id);
    v_delta_total := v_delta_total + v_delta;
    v_adjustments := v_adjustments || jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'lancamento_id', v_origin_id, 'numero_rol', v_origin->>'numero',
      'data_rol', v_origin->>'data', 'produto', 'Ajuste de refaturamento',
      'quantidade', 0, 'unidade', 'ajuste', 'valor_unitario', v_delta, 'valor_total', v_delta,
      'tipo_linha', 'ajuste_refaturamento', 'motivo', trim(v_adjustment->>'motivo')
    ));
  END LOOP;
  v_total := (v_preview->>'valorAtual')::numeric + v_delta_total;
  IF v_total <= 0 OR v_total > 9999999999.99 THEN
    RAISE EXCEPTION 'O total da fatura substituta deve ser positivo e válido';
  END IF;

  -- Reuse the existing billing command for commercial checks, snapshots and links.
  v_replacement_id := (public.fechar_faturamento_rols('industrial', v_invoice.cliente_id,
    v_invoice.periodo_inicio, v_invoice.periodo_fim, v_ids,
    'invoice-rebill:' || gen_random_uuid()::text, v_reason)->>'id')::uuid;
  UPDATE public.faturas
  SET valor_total = v_total, itens_snapshot = coalesce(itens_snapshot, '[]'::jsonb) || v_adjustments
  WHERE id = v_replacement_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN RAISE EXCEPTION 'Não foi possível finalizar a fatura substituta'; END IF;

  v_result := jsonb_build_object('faturaOrigemId', _fatura_cancelada_id, 'faturaSubstitutaId', v_replacement_id,
    'valorOriginal', v_invoice.valor_total, 'valorSubstituto', v_total,
    'quantidadeOrigens', cardinality(v_ids), 'quantidadeAjustes', cardinality(v_seen), 'idempotent', false);
  INSERT INTO private.invoice_revision_commands
    (tenant_id, invoice_id, command, idempotency_key, request, result, actor_id)
  VALUES (v_tenant, _fatura_cancelada_id, 'rebill', _idempotency_key, v_request, v_result, auth.uid());
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.cancelar_fatura(uuid,text,integer,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.obter_previa_refaturamento_industrial(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.refaturar_fatura_industrial(uuid,text,jsonb,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancelar_fatura(uuid,text,integer,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.obter_previa_refaturamento_industrial(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.refaturar_fatura_industrial(uuid,text,jsonb,text,text) TO authenticated;
