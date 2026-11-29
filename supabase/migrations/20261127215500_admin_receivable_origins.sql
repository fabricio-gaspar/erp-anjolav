-- Expose persisted document references without changing receivable balance calculations.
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
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF _area IS NULL OR _area NOT IN ('central', 'residencial', 'industrial')
     OR coalesce(_origem, 'todos') NOT IN ('todos','fatura','pdv_loja','pdv_industrial','asaas','manual','contrato')
     OR coalesce(_situacao, 'todos') NOT IN ('todos','aberto','pendente','atrasado','parcial','recebido','cancelado','estornado')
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
      CASE WHEN v.origem = 'fatura' THEN f.id ELSE referenced_invoice.fatura_id END AS fatura_id,
      source_order.id AS rol_id,
      coalesce(f.operation_type::text, referenced_invoice.operation,
        source_order.operation_type::text, CASE
          WHEN source_order.origem IN ('loja','residencial','domestico') THEN 'domestico'
          WHEN source_order.origem = 'industrial' THEN 'industrial' END) AS origem_operacao,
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
        THEN min(link.operation_type::text) END AS operation_type,
        CASE WHEN count(DISTINCT link.roll_id) = 1 THEN min(link.roll_id::text)::uuid END AS rol_id
      FROM charge_links link
      WHERE v.origem = 'asaas' AND link.charge_id = v.id
    ) linked ON true
    LEFT JOIN LATERAL (
      SELECT CASE WHEN count(*) = 1 THEN min(invoice.id::text)::uuid END AS fatura_id,
        CASE WHEN count(*) = 1 THEN min(invoice.operation_type::text) END AS operation,
        count(*) AS matches
      FROM public.faturas invoice
      WHERE v.origem = 'asaas' AND invoice.asaas_charge_id = v.id AND invoice.tenant_id = v_tenant
    ) referenced_invoice ON true
    LEFT JOIN public.ordens_servico source_order ON source_order.tenant_id = v_tenant AND source_order.id =
      CASE WHEN v.origem IN ('pdv_loja','pdv_industrial','manual') THEN cm.ordem_servico_id
           WHEN v.origem = 'asaas' AND referenced_invoice.matches = 0 THEN linked.rol_id END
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
      NULL::uuid AS categoria_id, NULL::uuid AS centro_custo_id, o.created_at,
      NULL::uuid AS fatura_id, o.id AS rol_id,
      CASE scope.area WHEN 'residencial' THEN 'domestico' WHEN 'industrial' THEN 'industrial' END AS origem_operacao,
      scope.area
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
      categoria_id, centro_custo_id, created_at, fatura_id, rol_id, origem_operacao
    FROM base
    WHERE (_area = 'central' OR area = _area) AND private.can_access_area(area)
  ), filtered AS MATERIALIZED (
    SELECT * FROM scoped
    WHERE (coalesce(_origem, 'todos') = 'todos' OR origem = _origem)
      AND (coalesce(_situacao, 'todos') = 'todos' OR status = _situacao
        OR (_situacao = 'aberto' AND status IN ('pendente','atrasado','parcial')))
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
      coalesce(sum(valor_recebido), 0) AS valor_recebido,
      jsonb_build_object('total', count(*) FILTER (WHERE status IN ('pendente','atrasado','parcial') AND data_vencimento < v_today), 'valor',
        coalesce(sum(greatest(valor - valor_recebido,0)) FILTER (WHERE status IN ('pendente','atrasado','parcial') AND data_vencimento < v_today),0)) AS atrasado,
      jsonb_build_object('total', count(*) FILTER (WHERE status IN ('pendente','atrasado','parcial') AND data_vencimento = v_today), 'valor',
        coalesce(sum(greatest(valor - valor_recebido,0)) FILTER (WHERE status IN ('pendente','atrasado','parcial') AND data_vencimento = v_today),0)) AS hoje,
      jsonb_build_object('total', count(*) FILTER (WHERE status IN ('pendente','atrasado','parcial') AND data_vencimento > v_today AND data_vencimento <= v_today + 7), 'valor',
        coalesce(sum(greatest(valor - valor_recebido,0)) FILTER (WHERE status IN ('pendente','atrasado','parcial') AND data_vencimento > v_today AND data_vencimento <= v_today + 7),0)) AS proximo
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

-- Reads an exact invoice independently of the list dates and page.
CREATE FUNCTION public.consultar_fatura_faturamento_por_id(_area text, _fatura_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_tenant uuid := private.current_tenant_id();
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR v_tenant IS NULL OR _area IS NULL
     OR _area NOT IN ('central','industrial','residencial')
     OR NOT coalesce(private.can_access_area(_area),false)
     OR NOT coalesce(private.has_any_module_access(ARRAY['faturamento']),false) THEN
    RAISE EXCEPTION 'Sem permissão para consultar esta fatura' USING ERRCODE = '42501';
  END IF;

  SELECT to_jsonb(invoice_detail) INTO v_result
  FROM (
    select f.id, f.cliente_id, f.periodo_inicio, f.periodo_fim, f.valor_total,
      f.valor_pago, f.status_pagamento, f.versao_financeira, f.data_pagamento,
      f.status, f.tipo_relatorio, f.itens_snapshot, f.numero_nf, f.link_pdf_nf,
      f.protocolo_nfse, f.asaas_charge_id, f.boleto_url, f.boleto_linha_digitavel,
      f.forma_pagamento, f.data_vencimento, f.data_envio, f.created_at,
      f.configuracao_fiscal_id, f.nfse_status, f.operation_type, f.unidade_id,
      case when charge.id is null then null else jsonb_build_object(
        'status', charge.status, 'paid_at', charge.paid_at) end as asaas_charge,
      case when d.id is null then null else jsonb_build_object(
        'id', d.id, 'status', d.status, 'ambiente', d.ambiente,
        'numero', d.numero, 'chave_acesso', d.chave_acesso,
        'protocolo', d.protocolo, 'tentativas', d.tentativas,
        'autorizado_em', d.autorizado_em, 'cancelado_em', d.cancelado_em,
        'erros', d.erros
      ) end as nfse,
      case when cf.id is null then null else jsonb_build_object(
        'id', cf.id, 'nome', cf.nome, 'cnpj_final', right(regexp_replace(cf.cnpj, '\D', '', 'g'), 4),
        'ambiente', cf.ambiente, 'credencial_status', cf.credencial_status,
        'operation_type', cf.operation_type
      ) end as emitente,
      jsonb_build_object('razao_social', c.razao_social, 'cpf_cnpj', c.cpf_cnpj,
        'email', c.email, 'telefone', c.telefone, 'classificacao', c.classificacao) as cliente
    from public.faturas f
    join public.clientes c on c.id = f.cliente_id and c.tenant_id = f.tenant_id
    left join public.asaas_charges charge
      on charge.id = f.asaas_charge_id and charge.tenant_id = f.tenant_id
    left join lateral (
      select * from public.nfse_documentos doc
      where doc.fatura_id = f.id and doc.tenant_id = f.tenant_id
      order by doc.updated_at desc, doc.id desc limit 1
    ) d on true
    left join public.configuracoes_fiscais cf on cf.id = f.configuracao_fiscal_id and cf.tenant_id = f.tenant_id
    WHERE f.tenant_id = v_tenant AND f.id = _fatura_id
      AND (_area = 'central'
        OR f.operation_type::text = CASE _area WHEN 'residencial' THEN 'domestico' ELSE _area END
        OR (f.operation_type IS NULL AND EXISTS (
          SELECT 1 FROM public.lancamentos l
          JOIN public.ordens_servico o ON o.id = l.ordem_servico_id AND o.tenant_id = l.tenant_id
          WHERE l.fatura_id = f.id AND l.tenant_id = f.tenant_id
            AND coalesce(o.operation_type::text, CASE
              WHEN o.origem IN ('residencial','loja','domestico') THEN 'domestico'
              WHEN o.origem = 'industrial' THEN 'industrial' END)
              = CASE _area WHEN 'residencial' THEN 'domestico' ELSE _area END
        ))
      )
  ) invoice_detail;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.consultar_fatura_faturamento_por_id(text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consultar_fatura_faturamento_por_id(text,uuid) TO authenticated;
