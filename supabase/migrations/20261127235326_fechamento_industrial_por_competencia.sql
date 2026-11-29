-- Gregorian Easter (Meeus/Jones/Butcher), used for the movable holidays in São Roque.
CREATE FUNCTION private.pascoa_gregoriana(ano integer) RETURNS date
LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path = ''
AS $$
  WITH partes AS (
    SELECT ano % 19 AS a, ano / 100 AS b, ano % 100 AS c
  ), lunar AS (
    SELECT *, (19*a + b - b/4 - (b - (b+8)/25 + 1)/3 + 15) % 30 AS h FROM partes
  ), semanal AS (
    SELECT *, (32 + 2*(b%4) + 2*(c/4) - h - c%4) % 7 AS l FROM lunar
  ), ajuste AS (
    SELECT h + l - 7*((a + 11*h + 22*l)/451) + 114 AS n FROM semanal
  )
  SELECT make_date(ano, n/31, n%31 + 1) FROM ajuste;
$$;

CREATE FUNCTION private.calendario_faturamento_sao_roque() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.configuracoes_gerais
    WHERE tenant_id = private.current_tenant_id() AND upper(trim(endereco_uf)) = 'SP'
      AND lower(trim(endereco_cidade)) IN ('são roque','sao roque'));
$$;

CREATE FUNCTION private.primeiro_dia_util_faturamento(_mes date, _sao_roque boolean) RETURNS date
LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path = ''
AS $$
  WITH mes AS (
    SELECT date_trunc('month', _mes::timestamp)::date AS primeiro,
      private.pascoa_gregoriana(extract(year FROM _mes)::integer) AS pascoa
  )
  -- Only these fixed holidays can fall in the first week (Lei 662/1949).
  -- São Roque also observes Good Friday and Corpus Christi (TJSP municipal calendar).
  SELECT min(primeiro + n) FROM mes CROSS JOIN generate_series(0,6) AS n
  WHERE extract(isodow FROM primeiro + n) <= 5
    AND (extract(month FROM primeiro), extract(day FROM primeiro + n)) NOT IN ((1,1),(5,1),(11,2))
    AND NOT (_sao_roque AND primeiro + n IN (pascoa - 2, pascoa + 60));
$$;

CREATE FUNCTION private.ciclo_faturamento_industrial(
  _data date, _frequencia text, _dia integer, _base date, _sao_roque boolean
) RETURNS TABLE(inicio date, fim date, data_fechamento date)
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  mes date := date_trunc('month', _data::timestamp)::date;
  proximo_mes date := (mes + interval '1 month')::date;
BEGIN
  IF _frequencia = 'mensal' AND _dia = 1 THEN
    RETURN QUERY SELECT mes, proximo_mes - 1, private.primeiro_dia_util_faturamento(proximo_mes, _sao_roque);
  ELSIF _frequencia = 'quinzenal' AND _dia = 16 THEN
    IF _data < mes + 15 THEN
      RETURN QUERY SELECT mes, mes + 14, mes + 15;
    ELSE
      RETURN QUERY SELECT mes + 15, proximo_mes - 1, private.primeiro_dia_util_faturamento(proximo_mes, _sao_roque);
    END IF;
  ELSE
    RETURN QUERY SELECT p.inicio, p.fim, p.fim
      FROM private.periodo_faturamento_do_rol(_data, _frequencia, _dia, _base) p;
  END IF;
END;
$$;

-- Date-only lookup for the billing form. Uses exactly the same release calendar as the pending ROL list.
CREATE FUNCTION public.consultar_competencia_industrial(_frequencia text, _dia integer,
  _referencia date DEFAULT (now() AT TIME ZONE 'America/Sao_Paulo')::date)
RETURNS TABLE(inicio date, fim date, data_fechamento date)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  WITH parametros AS (
    SELECT date_trunc('month', _referencia::timestamp)::date AS mes, private.calendario_faturamento_sao_roque() AS local
    WHERE (_frequencia, _dia) IN (('mensal',1),('quinzenal',16))
  )
  SELECT c.inicio, c.fim, c.data_fechamento FROM parametros
  CROSS JOIN generate_series(-2,0) AS n
  CROSS JOIN (VALUES (0),(15)) AS dia(deslocamento)
  CROSS JOIN LATERAL private.ciclo_faturamento_industrial(
    (mes + n * interval '1 month')::date + deslocamento, _frequencia, _dia, NULL, local) c
  WHERE c.data_fechamento <= _referencia
  ORDER BY c.data_fechamento DESC LIMIT 1;
$$;

REVOKE ALL ON FUNCTION private.pascoa_gregoriana(integer), private.calendario_faturamento_sao_roque(),
  private.primeiro_dia_util_faturamento(date,boolean), private.ciclo_faturamento_industrial(date,text,integer,date,boolean),
  public.consultar_competencia_industrial(text,integer,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.pascoa_gregoriana(integer), private.calendario_faturamento_sao_roque(),
  private.primeiro_dia_util_faturamento(date,boolean), private.ciclo_faturamento_industrial(date,text,integer,date,boolean),
  public.consultar_competencia_industrial(text,integer,date) TO authenticated;

CREATE OR REPLACE FUNCTION public.consultar_avisos_fechamento_industrial()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_tenant uuid := private.current_tenant_id();
  v_sao_roque boolean := private.calendario_faturamento_sao_roque();
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF auth.uid() IS NULL OR v_tenant IS NULL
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
      SELECT d.cliente_id, d.razao_social, c.inicio, c.fim, c.data_fechamento,
        sum(d.quantidade)::integer AS quantidade, sum(d.valor) AS valor
      FROM elegiveis_por_dia d
      CROSS JOIN LATERAL private.ciclo_faturamento_industrial(
        d.data_retirada, d.tipo_faturamento, d.dia_fechamento, d.faturamento_data_base, v_sao_roque
      ) c
      WHERE c.data_fechamento <= v_hoje + 7
      GROUP BY d.cliente_id, d.razao_social, c.inicio, c.fim, c.data_fechamento
    )
    SELECT jsonb_build_object(
      'hoje', v_hoje,
      'items', coalesce(jsonb_agg(to_jsonb(ciclos) ORDER BY data_fechamento, lower(razao_social), cliente_id), '[]'::jsonb)
    )
    FROM ciclos
  );
END;
$function$;
