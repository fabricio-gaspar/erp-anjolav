-- The payment ledger remains admin-only. This reader exposes only grouped cash
-- amounts and the payment classification, with the same tenant and area checks.
CREATE FUNCTION private.cash_customer_report(_area text, _inicio date, _fim date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tenant uuid := private.current_tenant_id();
  v_is_central boolean := _area = 'central';
  v_operation text := CASE _area WHEN 'residencial' THEN 'domestico' WHEN 'industrial' THEN 'industrial' END;
  v_rows jsonb;
BEGIN
  IF _area IS NULL OR _area NOT IN ('central', 'residencial', 'industrial')
    OR _inicio IS NULL OR _fim IS NULL OR NOT isfinite(_inicio) OR NOT isfinite(_fim) OR _inicio > _fim THEN
    RAISE EXCEPTION 'Informe um período e uma operação válidos' USING ERRCODE = '22023';
  END IF;
  IF auth.uid() IS NULL OR v_tenant IS NULL
    OR NOT coalesce(private.can_access_area(_area), false)
    OR NOT coalesce(private.has_any_module_access(ARRAY['caixa', 'faturamento', 'relatorios']), false) THEN
    RAISE EXCEPTION 'Sem permissão para consultar este relatório' USING ERRCODE = '42501';
  END IF;

  WITH raw AS (
    SELECT (m.ocorrido_em AT TIME ZONE 'America/Sao_Paulo')::date AS dia,
      coalesce(m.cliente_id, p.cliente_id, o.cliente_id) AS cliente_id,
      upper(btrim(m.tipo)) AS tipo, m.evento_pagamento, m.valor,
      regexp_replace(translate(upper(btrim(coalesce(nullif(m.forma_pagamento, ''), p.metodo, ''))),
        'ÁÀÂÃÉÊÍÓÔÕÚÇ', 'AAAAEEIOOOUC'), '[^A-Z0-9]+', '_', 'g') AS forma,
      CASE upper(btrim(p.bandeira)) WHEN 'VISA' THEN 'VISA' WHEN 'MASTER' THEN 'MASTERCARD'
        WHEN 'MASTERCARD' THEN 'MASTERCARD' WHEN 'ELO' THEN 'ELO' WHEN 'AMEX' THEN 'AMEX'
        WHEN 'HIPERCARD' THEN 'HIPERCARD' END AS bandeira,
      upper(p.provedor) AS provedor, p.asaas_charge_id
    FROM public.caixa_movimentacoes m
    LEFT JOIN public.pdv_pagamentos p ON p.id = m.pdv_pagamento_id AND p.tenant_id = m.tenant_id
    LEFT JOIN public.ordens_servico o ON o.id = coalesce(m.ordem_servico_id, p.ordem_servico_id)
      AND o.tenant_id = m.tenant_id
    WHERE m.tenant_id = v_tenant
      AND m.ocorrido_em >= (_inicio::timestamp AT TIME ZONE 'America/Sao_Paulo')
      AND m.ocorrido_em < ((_fim + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')
      AND (v_is_central OR
        coalesce(m.operation_type::text, p.operation_type::text, o.operation_type::text,
          CASE WHEN o.origem IN ('residencial','loja','domestico') THEN 'domestico'
               WHEN o.origem = 'industrial' THEN 'industrial' END) = v_operation)
  ), classified AS (
    SELECT raw.*,
      CASE
        WHEN tipo IN ('REFORCO','SUPRIMENTO') THEN 'suprimento'
        WHEN tipo = 'SANGRIA' THEN 'sangria'
        WHEN tipo = 'ESTORNO' OR (evento_pagamento = 'ESTORNO' AND tipo IN ('VENDA','RECEBIMENTO','BAIXA','FATURA_RECEBIMENTO')) THEN 'estorno'
        WHEN tipo IN ('VENDA','RECEBIMENTO','BAIXA','FATURA_RECEBIMENTO') THEN 'recebimento'
      END AS evento,
      CASE
        WHEN tipo IN ('REFORCO','SUPRIMENTO','SANGRIA') THEN 'DINHEIRO'
        WHEN forma IN ('CARTAO_CREDITO','CREDITO') THEN concat_ws('_', 'CREDITO', bandeira)
        WHEN forma IN ('CARTAO_DEBITO','DEBITO') THEN concat_ws('_', 'DEBITO', bandeira)
        WHEN forma IN ('CREDITO_MASTER','DEBITO_MASTER') THEN replace(forma, '_MASTER', '_MASTERCARD')
        WHEN forma IN ('PIX_MAQUINA','PIX_MAQUININHA','PIX_LINK','PIX_LINK_MAQUINA') OR (forma = 'PIX' AND provedor = 'TERMINAL_EXTERNO') THEN 'PIX_MAQUINA'
        WHEN forma IN ('PIX_QR_CODE','PIX_QRCODE') OR (forma = 'PIX' AND provedor = 'ASAAS' AND asaas_charge_id IS NOT NULL) THEN 'PIX_QRCODE'
        WHEN forma IN ('PAGAMENTO_EM_C_C','C_C','DEPOSITO','TRANSFERENCIA') THEN 'TRANSFERENCIA'
        WHEN forma = '' THEN 'OUTROS'
        ELSE forma
      END AS metodo
    FROM raw
  ), grouped AS (
    SELECT r.dia, r.evento, r.metodo, c.id AS cliente_id,
      coalesce(nullif(btrim(c.nome_fantasia), ''), nullif(btrim(c.razao_social), '')) AS cliente,
      sum(round(abs(r.valor) * 100)) AS centavos
    FROM classified r
    LEFT JOIN public.clientes c ON c.id = r.cliente_id AND c.tenant_id = v_tenant
      AND r.evento IN ('recebimento','estorno')
      AND private.can_access_area(c.classificacao)
    WHERE r.evento IS NOT NULL AND r.forma NOT IN ('CREDITO_CLIENTE','FIDELIDADE')
    GROUP BY r.dia, r.evento, r.metodo, c.id, c.nome_fantasia, c.razao_social
    ORDER BY r.dia, r.evento, r.metodo, c.id
    LIMIT 10001
  )
  SELECT coalesce(jsonb_agg(to_jsonb(grouped)), '[]'::jsonb) INTO v_rows FROM grouped;

  IF jsonb_array_length(v_rows) > 10000 THEN
    RAISE EXCEPTION 'O período contém resultados demais. Reduza o intervalo para obter o relatório completo.'
      USING ERRCODE = '54000';
  END IF;
  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION private.cash_customer_report(text,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.cash_customer_report(text,date,date) TO authenticated;

CREATE FUNCTION public.consultar_caixa_por_cliente(_area text, _inicio date, _fim date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT private.cash_customer_report(_area, _inicio, _fim);
$$;

REVOKE ALL ON FUNCTION public.consultar_caixa_por_cliente(text,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consultar_caixa_por_cliente(text,date,date) TO authenticated;
