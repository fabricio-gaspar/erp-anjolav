CREATE OR REPLACE FUNCTION public.buscar_resumos_rol_pdv(_empresa uuid, _area text, _busca text, _tipo text, _item uuid, _etapa text, _de date, _ate date, _atendente uuid, _antes timestamp with time zone, _antes_id uuid)
 RETURNS SETOF jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with pagina as materialized (
    select o.id, o.created_at, o.numero, o.status, o.status_logistica, o.entrega_modalidade,
      o.data_retirada, o.data_previsao_entrega, o.data_entrega, o.valor_total, o.valor_pago,
      o.status_pagamento, o.forma_pagamento, o.condicao_pagamento, o.urgente,
      o.valor_acrescimo_express, o.valor_desconto, o.taxa_entrega, o.delivery_modelo_snapshot,
      o.delivery_distancia_km_snapshot, o.delivery_taxa_base_snapshot, o.delivery_taxa_km_snapshot,
      o.prioridade, o.recebimento_modalidade, o.percentual_urgencia, o.observacoes, o.atendente_id,
      jsonb_build_object('id',c.id,'razao_social',c.razao_social,'nome_fantasia',c.nome_fantasia,'telefone',c.telefone) as cliente
    from public.ordens_servico o
    join public.clientes c on c.id=o.cliente_id and c.tenant_id=o.tenant_id
    where o.tenant_id=_empresa
      and ((_area='industrial' and o.origem='industrial' and c.classificacao='industrial')
        or (_area='residencial' and o.origem in ('residencial','loja') and c.classificacao in ('residencial','domestico')))
      and (_etapa is null or o.status=_etapa)
      and (_de is null or o.data_retirada >= _de)
      and (_ate is null or o.data_retirada <= _ate)
      and (_atendente is null or o.atendente_id=_atendente)
      and (_antes is null or (o.created_at,o.id) < (_antes,_antes_id))
      and case _tipo
        when 'item' then o.id=(select i.ordem_servico_id from public.itens_ordem_servico i where i.id=_item and i.tenant_id=_empresa)
        when 'etiqueta' then o.numero=_busca
        when 'numero' then strpos(o.numero,_busca)>0
        when 'cliente' then strpos(lower(c.razao_social),lower(_busca))>0 or strpos(lower(c.nome_fantasia),lower(_busca))>0
        when 'filtros' then _etapa is not null or _de is not null or _ate is not null or _atendente is not null
        else false end
    order by o.created_at desc,o.id desc
    limit 31
  )
  select to_jsonb(p) || jsonb_build_object(
    'fatura', invoice.resumo,
    'atendente',case when f.id is not null then jsonb_build_object('id',f.id,'nome',f.nome) end,
    'quantidades',coalesce(t.quantidades,'{}'::jsonb))
  from pagina p
  left join public.funcionarios f on f.id=p.atendente_id and f.tenant_id=_empresa
  left join lateral (
    select jsonb_build_object(
      'id', fa.id, 'vencimento', fa.data_vencimento, 'total', fa.valor_total,
      'recebido', case when fa.status='cancelado' or fa.status_pagamento='cancelado' then 0 when ch.status='RECEIVED' then fa.valor_total else coalesce(fa.valor_pago,0) end,
      'status', case when fa.status='cancelado' or fa.status_pagamento='cancelado' then 'cancelado'
                     when fa.valor_total>0 and (ch.status='RECEIVED' or fa.valor_pago>=fa.valor_total) then 'pago'
                     when coalesce(fa.valor_pago,0)>0 then 'parcial' else 'pendente' end
    ) as resumo
    from public.lancamentos l
    join public.faturas fa on fa.id=l.fatura_id and fa.tenant_id=l.tenant_id and fa.cliente_id=l.cliente_id
    left join public.asaas_charges ch on ch.id=fa.asaas_charge_id and ch.tenant_id=fa.tenant_id
    where p.condicao_pagamento='faturado' and _area='industrial'
      and l.ordem_servico_id=p.id and l.tenant_id=_empresa and l.cliente_id=(p.cliente->>'id')::uuid
    order by (fa.status='cancelado' or fa.status_pagamento='cancelado'),fa.created_at desc,fa.id
    limit 1
  ) invoice on true
  cross join lateral (
    select jsonb_object_agg(g.unidade,g.quantidade) as quantidades
    from (
      select coalesce(nullif(prod.unidade,''),'unidade') as unidade,sum(i.quantidade) as quantidade
      from public.itens_ordem_servico i
      left join public.produtos prod on prod.id=i.produto_id
      where i.ordem_servico_id=p.id and i.tenant_id=_empresa
      group by 1
    ) g
  ) t
  order by p.created_at desc,p.id desc
$function$;
