\set ON_ERROR_STOP on
BEGIN;
DO $test$
DECLARE
  tenant_fixture uuid := gen_random_uuid();
  other_tenant uuid := gen_random_uuid();
  domestic_client uuid;
  industrial_client uuid;
  foreign_client uuid;
  actual integer;
BEGIN
  INSERT INTO public.tenants(id, nome, slug) VALUES
    (tenant_fixture, 'Lista de teste', 'lista-' || tenant_fixture),
    (other_tenant, 'Outra empresa', 'lista-' || other_tenant);
  INSERT INTO public.clientes(tenant_id, razao_social, classificacao)
    VALUES (tenant_fixture, 'Cliente doméstico teste', 'residencial') RETURNING id INTO domestic_client;
  INSERT INTO public.clientes(tenant_id, razao_social, classificacao)
    VALUES (tenant_fixture, 'Cliente industrial teste', 'industrial') RETURNING id INTO industrial_client;
  INSERT INTO public.clientes(tenant_id, razao_social, classificacao)
    VALUES (other_tenant, 'Cliente externo teste', 'residencial') RETURNING id INTO foreign_client;
  INSERT INTO public.ordens_servico(tenant_id, numero, cliente_id, origem, status, status_pagamento, entrega_modalidade, data_retirada, data_previsao_entrega, data_entrega, valor_total, valor_pago)
  VALUES
    (tenant_fixture, 'TEST-A', domestic_client, 'residencial', 'entregue', 'parcial', 'entrega', '2026-10-01', '2026-10-15', '2026-10-20', 100, 40),
    (tenant_fixture, 'TEST-B', domestic_client, 'residencial', 'lavagem', 'pendente', 'entrega', '2026-09-01', '2026-09-15', NULL, 50, 0),
    (tenant_fixture, 'TEST-C', industrial_client, 'industrial', 'expedicao', 'pendente', 'balcao', '2026-10-01', '2026-10-15', NULL, 75, 0),
    (other_tenant, 'TEST-D', foreign_client, 'residencial', 'lavagem', 'pendente', 'entrega', '2026-10-01', '2026-10-15', NULL, 200, 0);

  SELECT count(*) INTO actual FROM public.ordens_servico o JOIN public.clientes c ON c.id=o.cliente_id
    WHERE o.tenant_id=tenant_fixture AND c.tenant_id=tenant_fixture AND o.origem='residencial'
      AND o.entrega_modalidade='entrega' AND o.data_previsao_entrega='2026-10-15';
  IF actual <> 1 THEN RAISE EXCEPTION 'Previsão ou isolamento incorretos: %', actual; END IF;
  SELECT count(*) INTO actual FROM public.ordens_servico o JOIN public.clientes c ON c.id=o.cliente_id
    WHERE o.tenant_id=tenant_fixture AND c.tenant_id=tenant_fixture AND o.origem='residencial'
      AND o.entrega_modalidade='entrega' AND o.data_entrega='2026-10-20';
  IF actual <> 1 THEN RAISE EXCEPTION 'Entrega efetiva incorreta: %', actual; END IF;
  SELECT count(*) INTO actual FROM public.ordens_servico o
    WHERE o.tenant_id=tenant_fixture AND o.origem='residencial'
      AND o.status NOT IN ('entregue','cancelada','cancelado');
  IF actual <> 1 THEN RAISE EXCEPTION 'Pendência anterior não encontrada ou isolamento incorreto: %', actual; END IF;
  SELECT count(*) INTO actual FROM public.ordens_servico o
    WHERE o.tenant_id=tenant_fixture AND o.origem='industrial' AND o.status='expedicao';
  IF actual <> 1 THEN RAISE EXCEPTION 'Separação industrial incorreta: %', actual; END IF;
END;
$test$;
ROLLBACK;
