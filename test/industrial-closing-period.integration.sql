BEGIN;

DO $test$
DECLARE
  caso record;
  periodo record;
  loc boolean;
  tenant uuid := gen_random_uuid();
  ator uuid := gen_random_uuid();
  cliente uuid;
  caixa uuid;
  funcionario uuid;
  produto uuid;
  hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  inicio date := (date_trunc('month', hoje::timestamp) - interval '2 months')::date;
  fim date := (inicio + interval '1 month')::date - 1;
  dia date;
  venda jsonb;
  aviso jsonb;
  resultado jsonb;
  lancamentos uuid[];
  invoice_id uuid;
  expected_status text;
  payment_result jsonb;
  seen integer;
BEGIN
  FOR caso IN SELECT * FROM (VALUES
    ('2026-11-01','mensal',1,'2026-11-01','2026-11-30','2026-12-01'),
    ('2026-11-30','mensal',1,'2026-11-01','2026-11-30','2026-12-01'),
    ('2026-12-01','mensal',1,'2026-12-01','2026-12-31','2027-01-04'),
    ('2028-02-29','mensal',1,'2028-02-01','2028-02-29','2028-03-01'),
    ('2026-11-15','quinzenal',16,'2026-11-01','2026-11-15','2026-11-16'),
    ('2026-11-16','quinzenal',16,'2026-11-16','2026-11-30','2026-12-01'),
    ('2026-05-15','quinzenal',16,'2026-05-01','2026-05-15','2026-05-16'),
    ('2026-10-31','quinzenal',16,'2026-10-16','2026-10-31','2026-11-03'),
    ('2033-06-01','mensal',25,'2033-05-26','2033-06-25','2033-06-25')
  ) AS casos(rol,frequencia,ancora,inicio,fim,conferencia) LOOP
    SELECT * INTO STRICT periodo FROM private.ciclo_faturamento_industrial(caso.rol::date,caso.frequencia,caso.ancora,NULL,true);
    IF (periodo.inicio,periodo.fim,periodo.data_fechamento) IS DISTINCT FROM
      (caso.inicio::date,caso.fim::date,caso.conferencia::date) THEN
      RAISE EXCEPTION 'Competência incorreta para %: %',caso,periodo;
    END IF;
  END LOOP;
  IF private.primeiro_dia_util_faturamento('2027-05-01',true) <> DATE '2027-05-03'
    OR private.primeiro_dia_util_faturamento('2067-04-01',true) <> DATE '2067-04-04'
    OR private.primeiro_dia_util_faturamento('2051-06-01',true) <> DATE '2051-06-02' THEN
    RAISE EXCEPTION 'Calendário de feriados incorreto';
  END IF;

  INSERT INTO public.tenants(id,nome,slug) VALUES (tenant,'Teste de fechamento','fechamento-'||tenant);
  INSERT INTO auth.users(id) VALUES(ator);
  INSERT INTO public.tenant_memberships(tenant_id,user_id,role,enabled,is_active) VALUES(tenant,ator,'admin',true,true);
  INSERT INTO public.funcionarios(tenant_id,user_id,nome,login,cargo,ativo)
    VALUES(tenant,ator,'Teste','fechar-'||ator,'atendente',true) RETURNING id INTO funcionario;
  INSERT INTO public.area_permissoes(tenant_id,user_id,area) VALUES(tenant,ator,'industrial');
  INSERT INTO public.modulo_permissoes(tenant_id,funcionario_id,modulo_key,tem_acesso)
    SELECT tenant,funcionario,modulo,true FROM unnest(ARRAY['caixa','ordens','faturamento','clientes']) modulo
    ON CONFLICT (funcionario_id,modulo_key) DO UPDATE SET tem_acesso=true;
  INSERT INTO public.configuracoes_gerais(tenant_id,endereco_cidade,endereco_uf) VALUES(tenant,'São Roque','SP');
  INSERT INTO public.clientes(tenant_id,razao_social,classificacao) VALUES(tenant,'Teste industrial','industrial') RETURNING id INTO cliente;
  INSERT INTO public.configuracoes_pagamento_cliente(tenant_id,cliente_id,condicao_pagamento,tipo_faturamento,dia_fechamento,prazo_apos_emissao_dias,dia_vencimento)
    VALUES(tenant,cliente,'faturado','mensal',1,30,NULL);
  INSERT INTO public.caixas(tenant_id,operador,data_abertura,status) VALUES(tenant,'Teste',now(),'ABERTO') RETURNING id INTO caixa;
  INSERT INTO public.produtos(tenant_id,nome,preco,unidade,unidade_negocio) VALUES(tenant,'Peça de teste',20,'kg','ID1') RETURNING id INTO produto;

  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  EXECUTE 'SET LOCAL ROLE service_role';
  FOREACH dia IN ARRAY ARRAY[inicio,fim,fim+1] LOOP
    venda := public.criar_pedido_atendimento_v2(
      _cliente_id=>cliente,_caixa_id=>caixa,_data_previsao_entrega=>hoje+1,_urgente=>false,
      _percentual_urgencia=>0,_valor_desconto=>0,_motorista_id=>NULL,_veiculo_id=>NULL,
      _itens=>jsonb_build_array(jsonb_build_object('produto_id',produto,'quantidade',1)),
      _pagamento=>NULL,_criado_por=>ator,_idempotency_key=>tenant||':'||dia,
      _data_retirada=>hoje,_observacoes=>NULL,_recebimento_modalidade=>'balcao',_entrega_modalidade=>'balcao',
      _endereco_snapshot=>NULL,_taxa_entrega=>0,_permitir_excecao_capacidade=>false);
    -- Backdate only the synthetic ROL to exercise already completed periods.
    EXECUTE 'RESET ROLE';
    UPDATE public.ordens_servico SET data_retirada=dia WHERE id=(venda->'order'->>'id')::uuid AND tenant_id=tenant;
    EXECUTE 'SET LOCAL ROLE service_role';
  END LOOP;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub',ator::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ator,'role','authenticated')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT private.calendario_faturamento_sao_roque() INTO loc;
  IF loc IS DISTINCT FROM true THEN RAISE EXCEPTION 'Calendário da empresa indisponível'; END IF;
  FOR caso IN SELECT * FROM (VALUES
    ('2027-01-03','mensal',1,'2026-11-01','2026-11-30'),
    ('2027-01-04','mensal',1,'2026-12-01','2026-12-31'),
    ('2026-11-15','quinzenal',16,'2026-10-16','2026-10-31'),
    ('2026-11-16','quinzenal',16,'2026-11-01','2026-11-15'),
    ('2026-12-01','quinzenal',16,'2026-11-16','2026-11-30')
  ) AS casos(hoje,freq,ancora,inicio,fim) LOOP
    SELECT * INTO STRICT periodo FROM public.consultar_competencia_industrial(caso.freq,caso.ancora,caso.hoje::date);
    IF (periodo.inicio,periodo.fim) IS DISTINCT FROM (caso.inicio::date,caso.fim::date) THEN
      RAISE EXCEPTION 'Sugestão incorreta para %',caso;
    END IF;
  END LOOP;

  SELECT elem INTO STRICT aviso FROM jsonb_array_elements(public.consultar_avisos_fechamento_industrial()->'items') elem
    WHERE (elem->>'inicio')::date=inicio AND (elem->>'cliente_id')::uuid=cliente;
  IF (aviso->>'quantidade')::int <> 2 OR (aviso->>'valor')::numeric <> 40 OR (aviso->>'fim')::date <> fim
    OR (aviso->>'data_fechamento')::date <> private.primeiro_dia_util_faturamento(fim+1,true)
    OR EXISTS (SELECT FROM public.faturas WHERE cliente_id=cliente) THEN
    RAISE EXCEPTION 'Prévia ou agrupamento incorreto: %',aviso;
  END IF;

  resultado := public.consultar_rols_faturamento_periodo('industrial',cliente,inicio,fim,1,25);
  SELECT array_agg((r->>'lancamento_id')::uuid) INTO lancamentos FROM jsonb_array_elements(resultado->'items') r
    WHERE r->>'motivo_bloqueio' IS NULL;
  IF cardinality(lancamentos) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Conferência de ROLs incompleta'; END IF;
  resultado := public.fechar_faturamento_rols('industrial',cliente,inicio,fim,lancamentos,tenant||':aprovar',NULL);
  IF NOT EXISTS (SELECT FROM public.faturas WHERE id=(resultado->>'id')::uuid AND valor_total=40 AND data_vencimento=hoje+30)
    OR EXISTS (SELECT FROM jsonb_array_elements(public.consultar_avisos_fechamento_industrial()->'items') r
      WHERE (r->>'inicio')::date=inicio AND (r->>'cliente_id')::uuid=cliente) THEN
    RAISE EXCEPTION 'Fatura, vencimento ou remoção da pendência incorretos';
  END IF;
  invoice_id := (resultado->>'id')::uuid;
  FOREACH expected_status IN ARRAY ARRAY['pendente','parcial','pago'] LOOP
    IF expected_status <> 'pendente' THEN
      payment_result := public.registrar_pagamento_fatura(invoice_id,caixa,20,hoje,'PIX',NULL,NULL,
        CASE WHEN expected_status='parcial' THEN 0 ELSE 1 END,tenant||':'||expected_status);
    END IF;
    SELECT count(*) INTO seen FROM public.buscar_resumos_rol_pdv(tenant,'industrial','Teste industrial','cliente',NULL,NULL,inicio,fim,NULL,NULL,NULL) AS r
      WHERE r->'fatura'->>'id'=invoice_id::text AND r->'fatura'->>'status'=expected_status
        AND (r->'fatura'->>'total')::numeric=40
        AND (r->'fatura'->>'recebido')::numeric=CASE expected_status WHEN 'pago' THEN 40 WHEN 'parcial' THEN 20 ELSE 0 END;
    IF seen <> 2 THEN RAISE EXCEPTION 'O PDV deveria mostrar a mesma fatura % em dois ROLs, encontrou %',expected_status,seen; END IF;
  END LOOP;
  EXECUTE 'RESET ROLE';
END;
$test$;
ROLLBACK;
SELECT 'Competências, feriados, prévia, conferência, emissão e vencimento validados' AS resultado;
