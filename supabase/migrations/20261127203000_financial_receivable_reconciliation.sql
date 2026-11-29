-- The payment ledger is admin-only under RLS. Expose just the charge
-- linkage for receivables after checking finance, tenant, and order scope.
CREATE OR REPLACE FUNCTION private.receivable_charge_links()
RETURNS TABLE(payment_id uuid, charge_id uuid, roll_id uuid, operation_type public.operation_type)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p.id, p.asaas_charge_id, o.id, o.operation_type
  FROM public.pdv_pagamentos p
  JOIN public.ordens_servico o ON o.id = p.ordem_servico_id AND o.tenant_id = p.tenant_id
  WHERE p.asaas_charge_id IS NOT NULL
    AND p.tenant_id = (SELECT private.current_tenant_id())
    AND (SELECT auth.uid()) IS NOT NULL
    AND (SELECT private.has_any_module_access(ARRAY['contas_receber','faturamento']))
    AND private.can_access_client(o.cliente_id)
    AND private.can_access_area(CASE o.operation_type WHEN 'domestico' THEN 'residencial'
      WHEN 'industrial' THEN 'industrial' ELSE 'central' END);
$$;
REVOKE ALL ON FUNCTION private.receivable_charge_links() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.receivable_charge_links() TO authenticated;

CREATE OR REPLACE FUNCTION public.consultar_diretorio_contas_receber_v2(
  _area text, _busca text DEFAULT NULL, _data_fim date DEFAULT NULL,
  _data_inicio date DEFAULT NULL, _origem text DEFAULT 'todos',
  _pagina integer DEFAULT 1, _situacao text DEFAULT 'todos',
  _tamanho_pagina integer DEFAULT 25
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant uuid := private.current_tenant_id();
  v_page integer := greatest(coalesce(_pagina, 1), 1);
  v_size integer := least(greatest(coalesce(_tamanho_pagina, 25), 1), 100);
  v_result jsonb;
BEGIN
  IF _area IS NULL OR _area NOT IN ('central', 'residencial', 'industrial')
     OR coalesce(_origem, 'todos') NOT IN ('todos','fatura','pdv_loja','pdv_industrial','asaas','manual','contrato')
     OR coalesce(_situacao, 'todos') NOT IN ('todos','pendente','atrasado','parcial','recebido','cancelado','estornado')
     OR _data_inicio > _data_fim THEN
    RAISE EXCEPTION 'Filtros de contas a receber inválidos' USING ERRCODE = '22023';
  END IF;
  IF auth.uid() IS NULL OR v_tenant IS NULL
     OR NOT coalesce(private.can_access_area(_area), false)
     OR NOT coalesce(private.has_any_module_access(ARRAY['contas_receber','faturamento']), false) THEN
    RAISE EXCEPTION 'Sem permissão para consultar contas a receber' USING ERRCODE = '42501';
  END IF;

  WITH charge_links AS MATERIALIZED (
    SELECT * FROM private.receivable_charge_links()
  ), legacy AS MATERIALIZED (
    SELECT v.id, v.origem, v.cliente_id, v.cliente_nome, v.descricao,
      CASE WHEN cm.evento_pagamento = 'ESTORNO' THEN -abs(v.valor) ELSE v.valor END AS valor,
      CASE WHEN cm.evento_pagamento = 'ESTORNO' THEN -abs(v.valor_recebido) ELSE v.valor_recebido END AS valor_recebido,
      v.data_vencimento, v.data_recebimento,
      CASE WHEN cm.evento_pagamento = 'ESTORNO' THEN 'estornado' ELSE v.status END AS status,
      v.categoria_id, v.centro_custo_id, v.created_at,
      CASE coalesce(f.operation_type::text, cm.operation_type::text, linked.operation_type,
        CASE v.origem
          WHEN 'pdv_loja' THEN 'domestico'
          WHEN 'pdv_industrial' THEN 'industrial'
          WHEN 'contrato' THEN 'industrial'
          ELSE c.operation_type::text
        END)
        WHEN 'domestico' THEN 'residencial'
        WHEN 'industrial' THEN 'industrial'
        ELSE 'central'
      END AS area
    FROM public.v_contas_receber v
    LEFT JOIN public.faturas f ON v.origem = 'fatura' AND f.id = v.id AND f.tenant_id = v_tenant
    LEFT JOIN public.caixa_movimentacoes cm
      ON v.origem IN ('pdv_loja','pdv_industrial','manual') AND cm.id = v.id AND cm.tenant_id = v_tenant
    LEFT JOIN public.clientes c ON c.id = v.cliente_id AND c.tenant_id = v_tenant
    LEFT JOIN LATERAL (
      SELECT CASE WHEN count(DISTINCT link.operation_type) = 1
        THEN min(link.operation_type::text) END AS operation_type
      FROM charge_links link
      WHERE v.origem = 'asaas' AND link.charge_id = v.id
    ) linked ON true
    WHERE NOT EXISTS (
      SELECT 1 FROM charge_links link
      JOIN public.faturas invoice ON invoice.tenant_id = v_tenant AND invoice.asaas_charge_id = link.charge_id
      WHERE link.payment_id = cm.pdv_pagamento_id
    ) AND NOT EXISTS (
      SELECT 1 FROM charge_links link
      JOIN public.caixa_movimentacoes entry ON entry.tenant_id = v_tenant AND entry.pdv_pagamento_id = link.payment_id
      WHERE v.origem = 'asaas' AND link.charge_id = v.id AND entry.tipo = 'VENDA'
    )
  ), roll_balances AS (
    SELECT o.id,
      CASE WHEN scope.area = 'industrial' THEN 'pdv_industrial' ELSE 'pdv_loja' END AS origem,
      o.cliente_id, c.razao_social AS cliente_nome, 'Saldo do ROL nº ' || o.numero AS descricao,
      round(greatest(o.valor_total - coalesce(o.valor_pago, 0) - charges.em_aberto, 0), 2) AS valor,
      0::numeric AS valor_recebido, coalesce(o.data_previsao_entrega, (o.created_at AT TIME ZONE 'America/Sao_Paulo')::date) AS data_vencimento,
      NULL::date AS data_recebimento,
      CASE WHEN o.valor_pago > 0 THEN 'parcial' ELSE 'pendente' END AS status,
      NULL::uuid AS categoria_id, NULL::uuid AS centro_custo_id, o.created_at, scope.area
    FROM public.ordens_servico o
    JOIN public.clientes c ON c.id = o.cliente_id AND c.tenant_id = o.tenant_id
    CROSS JOIN LATERAL (
      SELECT CASE o.operation_type::text WHEN 'domestico' THEN 'residencial' WHEN 'industrial' THEN 'industrial'
        ELSE CASE WHEN o.origem IN ('loja','residencial','domestico') THEN 'residencial'
                  WHEN o.origem = 'industrial' THEN 'industrial' ELSE 'central' END
      END AS area
    ) scope
    CROSS JOIN LATERAL (
      SELECT coalesce(sum(greatest(l.valor - l.valor_recebido, 0)), 0) AS em_aberto
      FROM legacy l
      WHERE l.origem = 'asaas' AND l.area = scope.area
        AND l.status IN ('pendente','atrasado','parcial')
        AND EXISTS (
          SELECT 1 FROM charge_links link
          WHERE link.roll_id = o.id AND link.charge_id = l.id
        )
    ) charges
    WHERE o.tenant_id = v_tenant
      AND o.valor_total > coalesce(o.valor_pago, 0)
      AND coalesce(o.status, '') NOT IN ('cancelado', 'cancelada')
      AND coalesce(o.status_pagamento, '') NOT IN ('pago', 'cancelado')
      AND o.condicao_pagamento IS DISTINCT FROM 'faturado'
      AND NOT EXISTS (
        SELECT 1
        FROM public.lancamentos l
        LEFT JOIN public.lancamentos_fatura lf ON lf.lancamento_id = l.id AND lf.tenant_id = l.tenant_id
        JOIN public.faturas f ON f.tenant_id = l.tenant_id AND (f.id = l.fatura_id OR f.id = lf.fatura_id)
        WHERE l.tenant_id = o.tenant_id AND l.ordem_servico_id = o.id
          AND f.status IS DISTINCT FROM 'cancelado' AND f.status_pagamento IS DISTINCT FROM 'cancelado'
      )
  ), base AS (
    SELECT * FROM legacy
    UNION ALL
    SELECT * FROM roll_balances WHERE valor > 0
  ), scoped AS (
    SELECT id, origem, cliente_id, cliente_nome, descricao, valor, valor_recebido, data_vencimento,
      data_recebimento, CASE WHEN status IN ('pendente','parcial')
        AND data_vencimento < (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN 'atrasado' ELSE status END AS status,
      categoria_id, centro_custo_id, created_at
    FROM base
    WHERE (_area = 'central' OR area = _area) AND private.can_access_area(area)
  ), filtered AS MATERIALIZED (
    SELECT * FROM scoped
    WHERE (coalesce(_origem, 'todos') = 'todos' OR origem = _origem)
      AND (coalesce(_situacao, 'todos') = 'todos' OR status = _situacao)
      AND (_data_inicio IS NULL OR data_vencimento >= _data_inicio)
      AND (_data_fim IS NULL OR data_vencimento <= _data_fim)
      AND (nullif(trim(_busca), '') IS NULL OR cliente_nome ILIKE '%' || trim(_busca) || '%'
           OR descricao ILIKE '%' || trim(_busca) || '%')
  ), paged AS (
    SELECT * FROM filtered ORDER BY data_vencimento DESC NULLS LAST, created_at DESC, id DESC
    OFFSET (v_page::bigint - 1) * v_size LIMIT v_size
  ), totals AS (
    SELECT count(*) AS quantidade,
      count(*) FILTER (WHERE status IN ('pendente','atrasado','parcial')) AS quantidade_aberta,
      count(*) FILTER (WHERE status = 'recebido') AS quantidade_recebida,
      coalesce(sum(greatest(valor - valor_recebido, 0))
        FILTER (WHERE status IN ('pendente','atrasado','parcial')), 0) AS valor_aberto,
      coalesce(sum(valor_recebido), 0) AS valor_recebido
    FROM filtered
  )
  SELECT jsonb_build_object(
    'items', coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.data_vencimento DESC NULLS LAST, p.created_at DESC, p.id DESC)
      FROM paged p), '[]'::jsonb),
    'total', totals.quantidade, 'page', v_page, 'pageSize', v_size, 'summary', to_jsonb(totals)
  ) INTO v_result FROM totals;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.consultar_diretorio_contas_receber_v2(text,text,date,date,text,integer,text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consultar_diretorio_contas_receber_v2(text,text,date,date,text,integer,text,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.consultar_conciliacao_pdv(_area text, _inicio date, _fim date)
RETURNS TABLE(id uuid, rol text, cliente text, metodo text, data_pagamento timestamptz,
  valor_esperado numeric, valor_caixa numeric, diferenca numeric)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant uuid := private.current_tenant_id();
BEGIN
  IF _area IS NULL OR _area NOT IN ('central', 'residencial', 'industrial')
     OR _inicio IS NULL OR _fim IS NULL OR _inicio > _fim OR _fim - _inicio >= 366 THEN
    RAISE EXCEPTION 'Filtros de conciliação inválidos' USING ERRCODE = '22023';
  END IF;
  IF auth.uid() IS NULL OR v_tenant IS NULL
     OR NOT coalesce(private.can_access_area(_area), false)
     OR NOT coalesce(private.has_any_module_access(ARRAY['contas_receber','faturamento']), false) THEN
    RAISE EXCEPTION 'Sem permissão para consultar a conciliação' USING ERRCODE = '42501';
  END IF;

  IF NOT coalesce(private.is_tenant_admin(v_tenant), false) THEN
    RAISE EXCEPTION 'A conciliação exige um administrador da empresa ativa' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH reconciliation AS (
    SELECT p.id, o.numero, c.razao_social, p.metodo,
      coalesce(p.confirmado_em, p.created_at) AS pagamento_em,
      CASE WHEN p.status = 'CONFIRMADO' THEN round(p.valor, 2) ELSE 0::numeric END AS esperado,
      cash.registrado
    FROM public.pdv_pagamentos p
    JOIN public.ordens_servico o ON o.id = p.ordem_servico_id AND o.tenant_id = p.tenant_id
    JOIN public.clientes c ON c.id = o.cliente_id AND c.tenant_id = o.tenant_id
    CROSS JOIN LATERAL (
      SELECT CASE o.operation_type::text WHEN 'domestico' THEN 'residencial' WHEN 'industrial' THEN 'industrial'
        ELSE CASE WHEN o.origem IN ('loja','residencial','domestico') THEN 'residencial'
                  WHEN o.origem = 'industrial' THEN 'industrial' ELSE 'central' END
      END AS area
    ) scope
    CROSS JOIN LATERAL (
      SELECT round(coalesce(sum(CASE
        WHEN cm.tipo = 'ESTORNO' OR cm.evento_pagamento = 'ESTORNO' THEN -abs(cm.valor)
        ELSE cm.valor END), 0), 2) AS registrado
      FROM public.caixa_movimentacoes cm
      WHERE cm.tenant_id = p.tenant_id AND cm.pdv_pagamento_id = p.id
        AND cm.tipo IN ('VENDA','ESTORNO')
        AND coalesce(cm.evento_pagamento, 'CONFIRMACAO') IN ('CONFIRMACAO','ESTORNO')
    ) cash
    WHERE p.tenant_id = v_tenant AND p.status IN ('CONFIRMADO','ESTORNADO')
      AND p.metodo IN ('DINHEIRO','PIX','CARTAO_CREDITO','CARTAO_DEBITO','OUTRO')
      AND coalesce(p.confirmado_em, p.created_at) >= (_inicio::timestamp AT TIME ZONE 'America/Sao_Paulo')
      AND coalesce(p.confirmado_em, p.created_at) < ((_fim + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')
      AND (_area = 'central' OR scope.area = _area) AND private.can_access_area(scope.area)
  )
  SELECT r.id, r.numero, r.razao_social, r.metodo, r.pagamento_em, r.esperado,
    r.registrado, r.esperado - r.registrado
  FROM reconciliation r
  WHERE r.esperado <> r.registrado
  ORDER BY r.pagamento_em DESC, r.id;
END;
$$;

REVOKE ALL ON FUNCTION public.consultar_conciliacao_pdv(text,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consultar_conciliacao_pdv(text,date,date) TO authenticated;

