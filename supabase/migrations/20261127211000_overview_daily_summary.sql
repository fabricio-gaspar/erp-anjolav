-- Aggregates used only by the administrative overview. The caller's RLS remains active.
CREATE FUNCTION public.consultar_resumo_visao_geral(_area text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_tenant uuid := private.current_tenant_id();
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_start timestamptz := v_today::timestamp AT TIME ZONE 'America/Sao_Paulo';
  v_end timestamptz := (v_today + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo';
  v_month_start timestamp := date_trunc('month', v_today::timestamp);
  v_orders boolean := coalesce(private.has_any_module_access(ARRAY['ordens']), false);
  v_production boolean := coalesce(private.has_any_module_access(ARRAY['producao']), false);
  v_agenda boolean := coalesce(private.has_any_module_access(ARRAY['agenda']), false);
  v_billing boolean := coalesce(private.has_any_module_access(ARRAY['faturamento']), false);
  v_receiving boolean := coalesce(private.has_any_module_access(ARRAY['faturamento','contas_receber','caixa']), false);
  v_can_read_charges boolean := coalesce(private.has_any_module_access(ARRAY['faturamento','contas_receber']), false);
  v_payables boolean := coalesce(private.has_any_module_access(ARRAY['contas_pagar']), false);
  v_operation text;
  v_order_counts jsonb;
  v_agenda_counts jsonb;
  v_payable_totals jsonb;
  v_pieces numeric;
  v_received numeric;
  v_billed numeric;
BEGIN
  IF _area IS NULL OR _area NOT IN ('central','residencial','industrial') THEN
    RAISE EXCEPTION 'Operação inválida para a Visão Geral' USING ERRCODE = '22023';
  END IF;
  IF auth.uid() IS NULL OR v_tenant IS NULL
     OR NOT coalesce(private.can_access_area('central'), false)
     OR NOT coalesce(private.can_access_area(_area), false)
     OR NOT coalesce(private.has_any_module_access(ARRAY['dashboard']), false) THEN
    RAISE EXCEPTION 'Sem acesso à Visão Geral nesta empresa ou operação' USING ERRCODE = '42501';
  END IF;
  v_operation := CASE _area WHEN 'residencial' THEN 'domestico' WHEN 'industrial' THEN 'industrial' END;

  IF v_orders OR v_production THEN
    WITH ordens AS MATERIALIZED (
      SELECT o.id,o.status,o.status_logistica,o.created_at,o.data_previsao_entrega,o.data_entrega,o.entrega_modalidade
      FROM public.ordens_servico o
      WHERE o.tenant_id = v_tenant AND o.status NOT IN ('cancelado','cancelada')
        AND (v_operation IS NULL OR coalesce(o.operation_type::text, CASE
          WHEN o.origem IN ('loja','residencial','domestico') THEN 'domestico'
          WHEN o.origem = 'industrial' THEN 'industrial' END) = v_operation)
        AND (o.created_at >= v_start OR (o.status <> 'entregue' AND o.data_entrega IS NULL))
    ), abertas AS MATERIALIZED (
      SELECT * FROM ordens WHERE status <> 'entregue' AND data_entrega IS NULL
        AND status_logistica IS DISTINCT FROM 'entregue'
    )
    SELECT jsonb_build_object(
      'abertos_hoje', (SELECT count(*) FROM ordens WHERE created_at >= v_start AND created_at < v_end),
      'atrasados', count(*) FILTER (WHERE data_previsao_entrega < v_today),
      'prontos_retirada', count(*) FILTER (WHERE status = 'expedicao' AND entrega_modalidade IS DISTINCT FROM 'entrega'),
      'prontos_entrega', count(*) FILTER (WHERE status = 'expedicao' AND entrega_modalidade = 'entrega'),
      'delivery_hoje', count(*) FILTER (WHERE entrega_modalidade = 'entrega' AND data_previsao_entrega = v_today),
      'delivery_proximo', count(*) FILTER (WHERE entrega_modalidade = 'entrega'
        AND data_previsao_entrega > v_today AND data_previsao_entrega <= v_today + 7)
    ),
    CASE WHEN v_production THEN coalesce((
      SELECT sum(CASE WHEN lower(coalesce(p.unidade,'un')) IN ('kg','quilo','quilos','mt','m','metro','metros','m2','m²','metro quadrado')
        THEN 1 ELSE greatest(i.quantidade,0) END)
      FROM abertas o
      JOIN public.itens_ordem_servico i ON i.ordem_servico_id = o.id AND i.tenant_id = v_tenant
      LEFT JOIN public.produtos p ON p.id = i.produto_id AND p.tenant_id = i.tenant_id
      WHERE o.status IN ('separacao','lavagem','secagem','passadoria','embalagem')
    ),0) END
    INTO v_order_counts,v_pieces FROM abertas;
  END IF;

  IF v_agenda THEN
    SELECT jsonb_build_object('coletas',count(*) FILTER (WHERE a.tipo = 'retirada'),
      'entregas',count(*) FILTER (WHERE a.tipo = 'entrega'),'inicio',min(a.data))
    INTO v_agenda_counts
    FROM public.agendamentos a
    JOIN public.clientes c ON c.id = a.cliente_id AND c.tenant_id = a.tenant_id
    WHERE a.tenant_id = v_tenant AND a.data < v_today AND a.tipo IN ('retirada','entrega')
      AND a.status NOT IN ('cancelado','realizado')
      AND (v_operation IS NULL OR coalesce(a.operation_type::text, CASE
        WHEN c.classificacao IN ('domestico','residencial','loja') THEN 'domestico'
        WHEN c.classificacao = 'industrial' THEN 'industrial' END) = v_operation);
  END IF;

  IF v_billing THEN
    SELECT coalesce(sum(f.valor_total),0) INTO v_billed
    FROM public.faturas f
    JOIN public.clientes c ON c.id = f.cliente_id AND c.tenant_id = f.tenant_id
    WHERE f.tenant_id = v_tenant AND f.status IS DISTINCT FROM 'cancelado'
      AND f.status_pagamento IS DISTINCT FROM 'cancelado'
      AND coalesce(f.fechamento_aprovado_em,f.created_at) >= (v_month_start AT TIME ZONE 'America/Sao_Paulo')
      AND coalesce(f.fechamento_aprovado_em,f.created_at) < ((v_month_start + interval '1 month') AT TIME ZONE 'America/Sao_Paulo')
      AND (v_operation IS NULL OR coalesce(f.operation_type::text,CASE
        WHEN c.classificacao IN ('loja','residencial','domestico') THEN 'domestico'
        WHEN c.classificacao = 'industrial' THEN 'industrial' END) = v_operation);
  END IF;

  IF v_payables THEN
    WITH abertas AS (
      SELECT p.vencimento,p.valor - coalesce(p.valor_pago,0) AS saldo
      FROM public.contas_pagar p
      WHERE p.tenant_id = v_tenant AND p.status NOT IN ('pago','cancelado')
        AND p.valor > coalesce(p.valor_pago,0)
    )
    SELECT jsonb_build_object(
      'saldo', coalesce(sum(saldo),0),
      'atrasado', jsonb_build_object('total',count(*) FILTER (WHERE vencimento < v_today),
        'valor',coalesce(sum(saldo) FILTER (WHERE vencimento < v_today),0)),
      'hoje', jsonb_build_object('total',count(*) FILTER (WHERE vencimento = v_today),
        'valor',coalesce(sum(saldo) FILTER (WHERE vencimento = v_today),0)),
      'proximo', jsonb_build_object('total',count(*) FILTER (WHERE vencimento > v_today AND vencimento <= v_today + 7),
        'valor',coalesce(sum(saldo) FILTER (WHERE vencimento > v_today AND vencimento <= v_today + 7),0))
    ) INTO v_payable_totals FROM abertas;
  END IF;

  IF v_receiving THEN
    -- Cash receipts include manual invoice receipts and net out refunds.
    -- Credit and loyalty settle a ROL with an existing balance, without a new receipt.
    SELECT coalesce(sum(CASE WHEN m.tipo = 'ESTORNO' OR m.evento_pagamento = 'ESTORNO'
      THEN -abs(m.valor) ELSE m.valor END),0) INTO v_received
    FROM public.caixa_movimentacoes m
    LEFT JOIN public.ordens_servico o ON o.id = m.ordem_servico_id AND o.tenant_id = m.tenant_id
    LEFT JOIN public.clientes c ON c.id = coalesce(o.cliente_id,m.cliente_id) AND c.tenant_id = m.tenant_id
    WHERE m.tenant_id = v_tenant AND m.ocorrido_em >= v_start AND m.ocorrido_em < v_end
      AND m.tipo IN ('VENDA','FATURA_RECEBIMENTO','ESTORNO')
      AND (m.cliente_id IS NULL OR private.can_access_client(m.cliente_id))
      AND (m.ordem_servico_id IS NULL OR private.can_access_order(m.ordem_servico_id))
      AND upper(coalesce(m.forma_pagamento,'')) NOT IN ('CREDITO_CLIENTE','FIDELIDADE')
      AND (v_operation IS NULL OR coalesce(m.operation_type::text,o.operation_type::text,c.operation_type::text,
        CASE WHEN o.origem IN ('residencial','loja','domestico') THEN 'domestico' WHEN o.origem = 'industrial' THEN 'industrial' END) = v_operation);

    IF v_can_read_charges THEN
      -- A confirmed charge already represented as a PDV receipt enters the sum through cash only.
      v_received := v_received + coalesce((
        WITH links AS MATERIALIZED (SELECT * FROM private.receivable_charge_links())
        SELECT sum(a.value)
        FROM public.asaas_charges a
        LEFT JOIN public.clientes c ON c.id = a.cliente_id AND c.tenant_id = a.tenant_id
        LEFT JOIN LATERAL (
          SELECT CASE WHEN count(DISTINCT l.operation_type) = 1 THEN min(l.operation_type::text) END AS operation
          FROM links l WHERE l.charge_id = a.id
        ) linked ON true
        LEFT JOIN LATERAL (
          SELECT CASE WHEN count(DISTINCT f.operation_type) = 1 THEN min(f.operation_type::text) END AS operation
          FROM public.faturas f WHERE f.asaas_charge_id = a.id AND f.tenant_id = a.tenant_id
        ) invoiced ON true
        WHERE a.tenant_id = v_tenant AND a.paid_at >= v_start AND a.paid_at < v_end AND a.status = 'RECEIVED'
          AND (a.cliente_id IS NULL OR private.can_access_client(a.cliente_id))
          AND (v_operation IS NULL OR coalesce(invoiced.operation,linked.operation,c.operation_type::text) = v_operation)
          AND NOT EXISTS (
            SELECT 1 FROM links l
            JOIN public.caixa_movimentacoes m ON m.pdv_pagamento_id = l.payment_id
              AND m.tenant_id = a.tenant_id AND m.tipo = 'VENDA'
            WHERE l.charge_id = a.id
          )
      ),0);
    END IF;
  END IF;

  RETURN jsonb_build_object('hoje',v_today,'ordens',CASE WHEN v_orders THEN v_order_counts END,
    'pecas_em_producao',v_pieces,'agenda_atrasada',v_agenda_counts,'recebido_hoje',v_received,
    'faturado_mes',v_billed,'contas_pagar',v_payable_totals);
END;
$$;

REVOKE ALL ON FUNCTION public.consultar_resumo_visao_geral(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consultar_resumo_visao_geral(text) TO authenticated;


-- Add due-date buckets and a filter matching open balances to the existing directories.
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

CREATE OR REPLACE FUNCTION public.consultar_diretorio_contas_pagar(
  _busca text DEFAULT NULL,_data_fim date DEFAULT NULL,_data_inicio date DEFAULT NULL,
  _pagina integer DEFAULT 1,_situacao text DEFAULT 'todos',_tamanho_pagina integer DEFAULT 25
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path TO public,pg_temp
AS $function$
DECLARE
  v_tenant uuid:=private.current_tenant_id();
  v_page integer:=greatest(coalesce(_pagina,1),1);
  v_size integer:=least(greatest(coalesce(_tamanho_pagina,25),1),100);
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR v_tenant IS NULL
     OR NOT private.has_any_module_access(ARRAY['contas_pagar']::text[]) THEN
    RAISE EXCEPTION 'Sem permissão para consultar contas a pagar';
  END IF;
  IF coalesce(_situacao,'todos') NOT IN ('todos','aberto','pendente','atrasado','parcial','pago','cancelado')
     OR (_data_inicio IS NOT NULL AND _data_fim IS NOT NULL AND _data_inicio>_data_fim) THEN
    RAISE EXCEPTION 'Filtros de contas a pagar inválidos';
  END IF;
  WITH base AS (
    SELECT p.id,p.descricao,p.fornecedor,p.fornecedor_id,p.valor,coalesce(p.valor_pago,0) AS valor_pago,
      p.vencimento,p.data_pagamento,
      CASE WHEN p.status='pago' OR coalesce(p.valor_pago,0)>=p.valor THEN 'pago'
        WHEN p.status='cancelado' THEN 'cancelado'
        WHEN coalesce(p.valor_pago,0)>0 THEN 'parcial' ELSE 'pendente' END AS status,
      p.categoria,p.categoria_id,p.centro_custo_id,p.observacoes,
      coalesce(p.versao,1) AS versao,p.criado_por,p.atualizado_por,p.cancelado_em,
      p.cancelado_por,p.cancelamento_motivo,p.created_at,p.updated_at,
      CASE WHEN p.status='cancelado' THEN 'cancelado'
        WHEN p.status='pago' OR coalesce(p.valor_pago,0)>=p.valor THEN 'pago'
        WHEN coalesce(p.valor_pago,0)>0 THEN 'parcial'
        WHEN p.vencimento<current_date OR p.status='vencido' THEN 'atrasado'
        ELSE 'pendente' END AS status_exibicao
    FROM public.contas_pagar p
    WHERE p.tenant_id=v_tenant
  ), filtered AS (
    SELECT * FROM base
    WHERE (coalesce(_situacao,'todos')='todos' OR status_exibicao=_situacao
        OR (_situacao='aberto' AND status_exibicao IN ('pendente','atrasado','parcial')))
      AND (_data_inicio IS NULL OR vencimento>=_data_inicio)
      AND (_data_fim IS NULL OR vencimento<=_data_fim)
      AND (nullif(trim(_busca),'') IS NULL OR descricao ILIKE '%'||trim(_busca)||'%'
        OR coalesce(fornecedor,'') ILIKE '%'||trim(_busca)||'%'
        OR coalesce(categoria,'') ILIKE '%'||trim(_busca)||'%')
  ), paged AS (
    SELECT * FROM filtered ORDER BY vencimento ASC,created_at DESC,id DESC
    OFFSET (v_page-1)*v_size LIMIT v_size
  )
  SELECT jsonb_build_object(
    'items',coalesce((SELECT jsonb_agg(to_jsonb(paged) ORDER BY vencimento ASC,created_at DESC,id DESC) FROM paged),'[]'::jsonb),
    'total',(SELECT count(*) FROM filtered),'page',v_page,'pageSize',v_size,
    'summary',jsonb_build_object(
      'quantidade',(SELECT count(*) FROM filtered),
      'quantidade_aberta',(SELECT count(*) FROM filtered WHERE status_exibicao IN ('pendente','atrasado','parcial')),
      'quantidade_vencida',(SELECT count(*) FROM filtered WHERE status_exibicao='atrasado'),
      'valor_aberto',(SELECT coalesce(sum(greatest(valor-valor_pago,0)),0) FROM filtered WHERE status_exibicao IN ('pendente','atrasado','parcial')),
      'valor_pago',(SELECT coalesce(sum(valor_pago),0) FROM filtered WHERE status_exibicao<>'cancelado'),
      'valor_vencido',(SELECT coalesce(sum(greatest(valor-valor_pago,0)),0) FROM filtered WHERE status_exibicao='atrasado')
    )
  ) INTO v_result;
  RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.consultar_diretorio_contas_pagar(text,date,date,integer,text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.consultar_diretorio_contas_pagar(text,date,date,integer,text,integer) TO authenticated;
