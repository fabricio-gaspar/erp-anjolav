-- Exercise the two counter workflows with synthetic records in one transaction.
\set ON_ERROR_STOP on
BEGIN;
DO $test$
DECLARE
  tenant uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  employee uuid;
  cash uuid;
  customer uuid;
  product uuid;
  rol uuid;
  item uuid;
  launch uuid;
  invoice uuid;
  area text;
  sale jsonb;
  result jsonb;
  first_page uuid[];
  second_page uuid[];
  page_cursor jsonb;
  operational_stage text;
  sale_items jsonb;
  key_prefix text := 'handoff-' || tenant;
  billing_day date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  INSERT INTO public.tenants(id,nome,slug,status) VALUES (tenant,'Lavanderia de teste',key_prefix,'active');
  INSERT INTO auth.users(id) VALUES (actor);
  INSERT INTO public.tenant_memberships(tenant_id,user_id,role,enabled,is_active)
    VALUES (tenant,actor,'admin',true,true);
  INSERT INTO public.funcionarios(tenant_id,user_id,nome,login,cargo,ativo)
    VALUES (tenant,actor,'Atendente de teste',key_prefix,'atendente',true) RETURNING id INTO employee;
  INSERT INTO public.area_permissoes(tenant_id,user_id,area) VALUES (tenant,actor,'residencial'),(tenant,actor,'industrial');
  INSERT INTO public.modulo_permissoes(tenant_id,funcionario_id,modulo_key,tem_acesso)
    SELECT tenant,employee,module,true FROM unnest(ARRAY['caixa','ordens','producao','faturamento','clientes']) module
    ON CONFLICT (funcionario_id,modulo_key) DO UPDATE SET tem_acesso=true;
  INSERT INTO public.caixas(tenant_id,operador,data_abertura,status)
    VALUES (tenant,'Atendente de teste',now(),'ABERTO') RETURNING id INTO cash;
  FOREACH area IN ARRAY ARRAY['residencial','industrial'] LOOP
    INSERT INTO public.clientes(tenant_id,razao_social,classificacao,ativo)
      VALUES (tenant,'Cliente de teste ' || area,area,true) RETURNING id INTO customer;
    INSERT INTO public.produtos(tenant_id,nome,preco,unidade,unidade_negocio)
      VALUES (tenant,'Serviço de teste',20,CASE WHEN area='industrial' THEN 'kg' ELSE 'peca' END,
        CASE WHEN area='industrial' THEN 'ID1' ELSE 'ID2' END) RETURNING id INTO product;
    IF area='industrial' THEN
      INSERT INTO public.configuracoes_pagamento_cliente(tenant_id,cliente_id,condicao_pagamento,tipo_faturamento)
        VALUES(tenant,customer,'faturado','mensal');
    END IF;
    sale_items := jsonb_build_array(jsonb_build_object('produto_id',product,'quantidade',2));
    -- The pdv-payment Edge Function creates the sale as its service client.
    -- All subsequent operator actions go through the authenticated role.
    PERFORM set_config('request.jwt.claim.sub','',true);
    PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
    EXECUTE 'SET LOCAL ROLE service_role';
    sale := public.criar_pedido_atendimento_v2(
      _cliente_id=>customer,_caixa_id=>cash,_data_previsao_entrega=>current_date+7,_urgente=>false,
      _percentual_urgencia=>0,_valor_desconto=>0,_motorista_id=>NULL,_veiculo_id=>NULL,_itens=>sale_items,
      _pagamento=>CASE WHEN area='residencial' THEN '{"metodo":"DINHEIRO","valor":40,"valor_recebido":50}'::jsonb END,
      _criado_por=>actor,_idempotency_key=>key_prefix||area,_data_retirada=>current_date,_observacoes=>'Teste de conferência',
      _recebimento_modalidade=>'balcao',_entrega_modalidade=>'balcao',_endereco_snapshot=>NULL,_taxa_entrega=>0,
      _permitir_excecao_capacidade=>false);
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.sub',actor::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
    rol := (sale->'order'->>'id')::uuid;
    SELECT id INTO STRICT item FROM public.itens_ordem_servico WHERE ordem_servico_id=rol;
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT s INTO STRICT result FROM public.buscar_resumos_rol_pdv(
      tenant,area,'Cliente de teste','cliente',NULL,NULL,NULL,NULL,NULL,NULL,NULL) AS s;
    IF (result->>'id')::uuid IS DISTINCT FROM rol
       OR result->'cliente'->>'razao_social' IS DISTINCT FROM 'Cliente de teste ' || area
       OR (result->'quantidades'->>(CASE WHEN area='industrial' THEN 'kg' ELSE 'peca' END))::numeric IS DISTINCT FROM 2
       OR (result->>'valor_total')::numeric IS DISTINCT FROM 40 THEN
      RAISE EXCEPTION 'Resumo por operação incorreto';
    END IF;
    IF EXISTS (SELECT FROM public.buscar_resumos_rol_pdv(tenant,area,'','item',item,NULL,NULL,NULL,NULL,
          (result->>'created_at')::timestamptz,rol))
       OR EXISTS (SELECT FROM public.buscar_resumos_rol_pdv(tenant,
          CASE WHEN area='industrial' THEN 'residencial' ELSE 'industrial' END,'','item',item,NULL,NULL,NULL,NULL,NULL,NULL))
       OR NOT EXISTS (SELECT FROM public.buscar_resumos_rol_pdv(tenant,area,'','item',item,NULL,NULL,NULL,NULL,NULL,NULL))
       OR NOT EXISTS (SELECT FROM public.buscar_resumos_rol_pdv(tenant,area,result->>'numero','etiqueta',NULL,NULL,NULL,NULL,NULL,NULL,NULL)) THEN
      RAISE EXCEPTION 'Falha na paginação, no setor ou na busca por etiqueta';
    END IF;
    result := public.registrar_posicao_item_rol(item,'Prateleira A');
    IF (result->>'readyForCustomer')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'Posição não liberou o ROL'; END IF;
    IF area='residencial' THEN
      PERFORM public.dar_baixa_rol_pdv(rol);
      IF NOT EXISTS (SELECT 1 FROM public.ordens_servico WHERE id=rol AND status='entregue' AND valor_pago=40)
        THEN RAISE EXCEPTION 'Baixa do pagamento no balcão incorreta'; END IF;
      EXECUTE 'RESET ROLE';
      INSERT INTO public.ordens_servico(tenant_id,numero,cliente_id,origem,status,data_retirada,created_at)
        SELECT tenant,'PAGE-'||n,customer,area,'lavagem',billing_day,now() FROM generate_series(1,39) AS n;
      EXECUTE 'SET LOCAL ROLE authenticated';
      SELECT array_agg((s->>'id')::uuid ORDER BY pos),jsonb_agg(s ORDER BY pos)->29
        INTO first_page,page_cursor
        FROM public.buscar_resumos_rol_pdv(tenant,area,'','filtros',NULL,'lavagem',billing_day,billing_day,NULL,NULL,NULL)
             WITH ORDINALITY AS rows(s,pos);
      SELECT array_agg((s->>'id')::uuid ORDER BY pos) INTO second_page
        FROM public.buscar_resumos_rol_pdv(tenant,area,'','filtros',NULL,'lavagem',billing_day,billing_day,NULL,
             (page_cursor->>'created_at')::timestamptz,(page_cursor->>'id')::uuid) WITH ORDINALITY AS rows(s,pos);
      IF cardinality(first_page) IS DISTINCT FROM 31 OR cardinality(second_page) IS DISTINCT FROM 9
         OR first_page[1:30] && second_page OR first_page[31] IS DISTINCT FROM second_page[1] THEN
        RAISE EXCEPTION 'As páginas de ROLs com mesma data omitiram ou repetiram resultados';
      END IF;

      EXECUTE 'RESET ROLE';
      PERFORM set_config('request.jwt.claim.sub','',true);
      PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
      EXECUTE 'SET LOCAL ROLE service_role';
      sale := public.criar_pedido_atendimento_v2(
        _cliente_id=>customer,_caixa_id=>cash,_data_previsao_entrega=>current_date+7,_urgente=>false,
        _percentual_urgencia=>0,_valor_desconto=>0,_motorista_id=>NULL,_veiculo_id=>NULL,_itens=>sale_items,
        _pagamento=>NULL,_criado_por=>actor,_idempotency_key=>key_prefix||':retirada',
        _data_retirada=>current_date,_observacoes=>NULL,_recebimento_modalidade=>'balcao',
        _entrega_modalidade=>'balcao',_endereco_snapshot=>NULL,_taxa_entrega=>0,_permitir_excecao_capacidade=>false);
      EXECUTE 'RESET ROLE';
      rol := (sale->'order'->>'id')::uuid;
      SELECT id INTO STRICT item FROM public.itens_ordem_servico WHERE ordem_servico_id=rol;
      SELECT status INTO STRICT operational_stage FROM public.ordens_servico WHERE id=rol;
      PERFORM set_config('request.jwt.claim.sub',actor::text,true);
      PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
      EXECUTE 'SET LOCAL ROLE authenticated';
      result := public.registrar_posicao_item_rol(item,'Prateleira B');
      IF (result->>'readyForCustomer')::boolean IS DISTINCT FROM true
         OR NOT EXISTS (SELECT FROM public.ordens_servico WHERE id=rol AND status=operational_stage AND coalesce(valor_pago,0)=0)
        THEN RAISE EXCEPTION 'Disponibilização deve preservar o saldo a receber'; END IF;
      BEGIN
        PERFORM public.dar_baixa_rol_pdv(rol);
        RAISE EXCEPTION 'Baixa indevida antes de receber';
      EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'Receba o saldo pendente%' THEN RAISE; END IF;
      END;

      EXECUTE 'RESET ROLE';
      PERFORM set_config('request.jwt.claim.sub','',true);
      PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
      EXECUTE 'SET LOCAL ROLE service_role';
      PERFORM public.registrar_pagamento_pdv(rol,cash,'PIX',15,NULL,1,NULL,NULL,NULL,'RETIRADA',key_prefix||':pix',actor);
      PERFORM public.registrar_pagamento_pdv(rol,cash,'PIX',15,NULL,1,NULL,NULL,NULL,'RETIRADA',key_prefix||':pix',actor);
      IF NOT EXISTS (SELECT FROM public.ordens_servico WHERE id=rol AND status=operational_stage AND valor_pago=15)
         OR (SELECT count(*) FROM public.pdv_pagamentos WHERE ordem_servico_id=rol) <> 1
        THEN RAISE EXCEPTION 'PIX parcial ou idempotência incorreta'; END IF;
      EXECUTE 'RESET ROLE';
      PERFORM set_config('request.jwt.claim.sub',actor::text,true);
      PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
      EXECUTE 'SET LOCAL ROLE authenticated';
      BEGIN
        PERFORM public.dar_baixa_rol_pdv(rol);
        RAISE EXCEPTION 'Baixa indevida com pagamento parcial';
      EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'Receba o saldo pendente%' THEN RAISE; END IF;
      END;
      EXECUTE 'RESET ROLE';
      PERFORM set_config('request.jwt.claim.sub','',true);
      PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
      EXECUTE 'SET LOCAL ROLE service_role';
      PERFORM public.registrar_pagamento_pdv(rol,cash,'DINHEIRO',25,30,1,NULL,NULL,NULL,'RETIRADA',key_prefix||':cash',actor);
      EXECUTE 'RESET ROLE';
      PERFORM set_config('request.jwt.claim.sub',actor::text,true);
      PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
      EXECUTE 'SET LOCAL ROLE authenticated';
      PERFORM public.dar_baixa_rol_pdv(rol);
      IF NOT EXISTS (SELECT FROM public.ordens_servico WHERE id=rol AND status='entregue' AND valor_pago=40)
        THEN RAISE EXCEPTION 'Baixa do ROL recebido na retirada incorreta'; END IF;
    ELSE
      PERFORM public.registrar_qualidade_pedido(rol,jsonb_build_array(jsonb_build_object(
        'item_id',item,'origem','PENDENTE','resultado','RETIDO','quantidade',2,'motivo','Revisão de teste')),
        NULL,NULL,NULL,key_prefix||':retido');
      result := public.registrar_posicao_item_rol(item,'Prateleira A');
      IF (result->>'allItemsPositioned')::boolean IS DISTINCT FROM true OR (result->>'readyForCustomer')::boolean IS DISTINCT FROM false
        THEN RAISE EXCEPTION 'Uma posição não resolve a retenção de qualidade'; END IF;
      PERFORM public.registrar_qualidade_pedido(rol,jsonb_build_array(jsonb_build_object(
        'item_id',item,'origem','RETIDO','resultado','APROVADO','quantidade',2)),
        NULL,NULL,NULL,key_prefix||':aprovado');
      BEGIN
        UPDATE public.itens_ordem_servico SET preco_unitario=30 WHERE id=item;
        RAISE EXCEPTION 'Alteração do preço faturado deveria ter sido bloqueada';
      EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'Este atendimento já possui lançamento%' THEN RAISE; END IF;
      END;
      FOR part IN 1..2 LOOP
        result := public.registrar_entrega_parcial_pedido(rol,jsonb_build_array(jsonb_build_object('item_id',item,'quantidade',1)),
          'Recebedor de teste',NULL,NULL,false,NULL,NULL,key_prefix||':entrega:'||part);
        IF result->>'logisticsStatus' IS DISTINCT FROM (CASE WHEN part=1 THEN 'entrega_parcial' ELSE 'entregue' END)
          THEN RAISE EXCEPTION 'Entrega parcial ou integral incorreta: %',result; END IF;
      END LOOP;
      IF NOT EXISTS (SELECT 1 FROM public.ordens_servico WHERE id=rol AND status='entregue' AND coalesce(valor_pago,0)=0 AND condicao_pagamento='faturado')
        THEN RAISE EXCEPTION 'Entrega faturada alterou o saldo'; END IF;
      SELECT id INTO STRICT launch FROM public.lancamentos WHERE ordem_servico_id=rol;
      result := public.fechar_faturamento_rols(_area=>'industrial',_cliente_id=>customer,_periodo_inicio=>current_date,
        _periodo_fim=>current_date,_lancamento_ids=>ARRAY[launch],_idempotency_key=>key_prefix||':fatura',_observacao=>NULL);
      invoice := (result->>'id')::uuid;
      result := public.registrar_pagamento_fatura(invoice,cash,15,billing_day,'PIX',NULL,NULL,0,key_prefix||':parcial');
      IF (result->>'saldo')::numeric IS DISTINCT FROM 25 THEN RAISE EXCEPTION 'Saldo parcial incorreto'; END IF;
      result := public.registrar_pagamento_fatura(invoice,cash,25,billing_day,'PIX',NULL,NULL,1,key_prefix||':pago');
      IF result->>'statusPagamento' IS DISTINCT FROM 'pago' THEN RAISE EXCEPTION 'Quitação incorreta'; END IF;
    END IF;
    EXECUTE 'RESET ROLE';
  END LOOP;
END;
$test$;
ROLLBACK;
SELECT 'Domestic immediate and partial pickup payments, availability, closing and industrial invoicing passed' AS result;
