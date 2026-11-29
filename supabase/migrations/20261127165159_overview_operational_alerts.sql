-- Optional time in the company's operating time zone. NULL keeps the reminder inactive.
ALTER TABLE public.configuracoes_gerais
  ADD COLUMN IF NOT EXISTS caixa_horario_fechamento time(0);
ALTER TABLE public.configuracoes_gerais
  ADD CONSTRAINT caixa_horario_fechamento_valid CHECK (caixa_horario_fechamento < time '24:00');

-- The ROL belongs to the first closing on or after its entry date.
-- Keep the same month-end clipping and 10/20-day anchor as billingCycles.ts.
CREATE FUNCTION private.periodo_faturamento_do_rol(
  _data date, _frequencia text, _dia integer, _base date
) RETURNS TABLE(inicio date, fim date)
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = ''
AS $$
  WITH meses AS (
    SELECT (date_trunc('month', _data::timestamp) + n * interval '1 month')::date AS inicio_mes
    FROM generate_series(-1, 1) AS n
    WHERE _frequencia IN ('mensal', 'quinzenal')
      AND _dia BETWEEN 1 AND CASE _frequencia WHEN 'quinzenal' THEN 16 ELSE 31 END
  ), datas AS (
    SELECT least(inicio_mes + (_dia + d - 1),
      (inicio_mes + interval '1 month')::date - 1) AS fechamento
    FROM meses CROSS JOIN (VALUES (0), (15)) AS deslocamento(d)
    WHERE d = 0 OR _frequencia = 'quinzenal'
  ), recorrente AS (
    SELECT max(fechamento) FILTER (WHERE fechamento < _data) + 1 AS inicio,
           min(fechamento) FILTER (WHERE fechamento >= _data) AS fim
    FROM datas
  ), intervalo AS (
    SELECT CASE _frequencia WHEN 'a_cada_10_dias' THEN 10 WHEN 'a_cada_20_dias' THEN 20 END AS dias
  )
  SELECT recorrente.inicio, recorrente.fim FROM recorrente
  WHERE recorrente.inicio IS NOT NULL AND recorrente.fim IS NOT NULL
  UNION ALL
  SELECT _base + ((_data - _base) / dias) * dias,
         _base + ((_data - _base) / dias) * dias + dias - 1
  FROM intervalo WHERE dias IS NOT NULL AND _data >= _base;
$$;
REVOKE ALL ON FUNCTION private.periodo_faturamento_do_rol(date,text,integer,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.periodo_faturamento_do_rol(date,text,integer,date) TO authenticated;

CREATE FUNCTION public.consultar_avisos_fechamento_industrial()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_tenant uuid := private.current_tenant_id();
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF auth.uid() IS NULL OR v_tenant IS NULL
    OR NOT COALESCE(private.can_access_area('central'), false)
    OR NOT COALESCE(private.can_access_area('industrial'), false)
    OR NOT COALESCE(private.has_any_module_access(ARRAY['faturamento']), false) THEN
    RAISE EXCEPTION 'Sem permissão para consultar os fechamentos industriais' USING ERRCODE = '42501';
  END IF;

  RETURN (
    WITH elegiveis_por_dia AS (
      SELECT os.cliente_id, c.razao_social, os.data_retirada, p.tipo_faturamento,
        p.dia_fechamento, p.faturamento_data_base,
        count(*)::integer AS quantidade, sum(os.valor_total) AS valor
      FROM public.lancamentos l
      JOIN public.ordens_servico os ON os.id = l.ordem_servico_id AND os.tenant_id = l.tenant_id
      JOIN public.clientes c ON c.id = os.cliente_id AND c.tenant_id = os.tenant_id AND c.ativo
      JOIN public.configuracoes_pagamento_cliente p ON p.cliente_id = c.id AND p.tenant_id = c.tenant_id
      WHERE l.tenant_id = v_tenant AND l.cliente_id = c.id AND l.status = 'pendente' AND l.fatura_id IS NULL
        AND (os.operation_type = 'industrial'
          OR (os.operation_type IS NULL AND coalesce(os.origem, 'industrial') = 'industrial'))
        AND os.data_retirada <= v_hoje
        AND os.condicao_pagamento = 'faturado' AND p.condicao_pagamento = 'faturado'
        AND os.status <> 'cancelada' AND coalesce(os.status_pagamento,'pendente') <> 'pago'
        AND coalesce(os.valor_pago,0) = 0 AND os.valor_total > 0 AND l.valor_total = os.valor_total
        AND EXISTS (
          SELECT 1 FROM public.itens_lancamento i WHERE i.lancamento_id = l.id AND i.tenant_id = l.tenant_id
          GROUP BY i.lancamento_id HAVING round(sum(i.subtotal), 2) = round(l.valor_total, 2)
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.lancamentos_fatura lf
          JOIN public.faturas f ON f.id = lf.fatura_id AND f.tenant_id = lf.tenant_id
          WHERE lf.lancamento_id = l.id AND lf.tenant_id = l.tenant_id AND f.status <> 'cancelado'
        )
      GROUP BY os.cliente_id, c.razao_social, os.data_retirada, p.tipo_faturamento, p.dia_fechamento, p.faturamento_data_base
    ), ciclos AS (
      SELECT d.cliente_id, d.razao_social, c.inicio, c.fim,
        sum(d.quantidade)::integer AS quantidade, sum(d.valor) AS valor
      FROM elegiveis_por_dia d
      CROSS JOIN LATERAL private.periodo_faturamento_do_rol(
        d.data_retirada, d.tipo_faturamento, d.dia_fechamento, d.faturamento_data_base
      ) c
      WHERE c.fim <= v_hoje + 7
      GROUP BY d.cliente_id, d.razao_social, c.inicio, c.fim
    )
    SELECT jsonb_build_object(
      'hoje', v_hoje,
      'items', coalesce(jsonb_agg(to_jsonb(ciclos) ORDER BY fim, lower(razao_social), cliente_id), '[]'::jsonb)
    )
    FROM ciclos
  );
END;
$$;
REVOKE ALL ON FUNCTION public.consultar_avisos_fechamento_industrial() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consultar_avisos_fechamento_industrial() TO authenticated;

CREATE FUNCTION public.consultar_avisos_insumos_visao_geral()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_tenant uuid := private.current_tenant_id();
BEGIN
  IF auth.uid() IS NULL OR v_tenant IS NULL
    OR NOT COALESCE(private.can_access_area('central'), false)
    OR NOT COALESCE(private.has_any_module_access(ARRAY['produtos']), false) THEN
    RAISE EXCEPTION 'Sem permissão para consultar os avisos de estoque' USING ERRCODE = '42501';
  END IF;

  RETURN (
    WITH insumos AS MATERIALIZED (
      SELECT id, nome, unidade, quantidade_atual AS saldo, quantidade_minima AS minimo
      FROM public.estoque_produtos
      WHERE tenant_id = v_tenant AND ativo AND (quantidade_atual <= 0 OR quantidade_atual < quantidade_minima)
    ), zerados AS (
      SELECT *, greatest(minimo - saldo, 0) AS repor
      FROM insumos WHERE saldo <= 0 ORDER BY lower(nome), id LIMIT 3
    ), baixos AS (
      SELECT *, minimo - saldo AS repor
      FROM insumos WHERE saldo > 0
      ORDER BY saldo / nullif(minimo,0), lower(nome), id LIMIT 3
    )
    SELECT jsonb_build_object(
      'zerados', jsonb_build_object(
        'total', (SELECT count(*) FROM insumos WHERE saldo <= 0),
        'items', coalesce((SELECT jsonb_agg(to_jsonb(z) ORDER BY lower(z.nome), z.id) FROM zerados z), '[]'::jsonb)
      ),
      'baixos', jsonb_build_object(
        'total', (SELECT count(*) FROM insumos WHERE saldo > 0),
        'items', coalesce((SELECT jsonb_agg(to_jsonb(b) ORDER BY b.saldo / nullif(b.minimo,0), lower(b.nome), b.id) FROM baixos b), '[]'::jsonb)
      )
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.consultar_avisos_insumos_visao_geral() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consultar_avisos_insumos_visao_geral() TO authenticated;
