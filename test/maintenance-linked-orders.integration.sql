-- Reproduce the maintenance review for an order with a cash payment and message history.
BEGIN;
DO $test$
DECLARE
  t uuid := gen_random_uuid(); a uuid := gen_random_uuid(); customer uuid; product uuid;
  ord uuid := gen_random_uuid(); lancamento uuid := gen_random_uuid(); caixa uuid; pagamento uuid; review jsonb; expanded jsonb;
  chosen text[] := ARRAY['ordens_servico','itens_ordem_servico','lancamentos','itens_lancamento','mensagens_log','caixas','caixa_movimentacoes'];
  extras text[] := ARRAY['pdv_pagamentos','mensagens_log_eventos','fidelidade_lancamentos'];
BEGIN
  INSERT INTO public.tenants (id,nome,slug) VALUES(t,'Teste de revisão de vínculos','review-deps-'||t);
  INSERT INTO auth.users (id) VALUES(a);
  INSERT INTO public.tenant_memberships (tenant_id,user_id,role,enabled,is_active) VALUES(t,a,'admin',true,true);
  INSERT INTO public.clientes (tenant_id,razao_social,classificacao) VALUES(t,'Cliente fictício','residencial') RETURNING id INTO customer;
  INSERT INTO public.produtos (tenant_id,nome,preco,unidade,unidade_negocio) VALUES(t,'Item fictício',20,'peca','ID2') RETURNING id INTO product;
  INSERT INTO public.ordens_servico (id,tenant_id,numero,cliente_id,origem,valor_total,status,data_retirada,condicao_pagamento)
    VALUES(ord,t,'QA-DEPENDENCIAS',customer,'residencial',20,'retirada',current_date,'faturado');
  INSERT INTO public.itens_ordem_servico (tenant_id,ordem_servico_id,produto_id,quantidade,preco_unitario,subtotal)
    VALUES(t,ord,product,1,20,20);
  INSERT INTO public.lancamentos(id,tenant_id,cliente_id,ordem_servico_id,valor_total)
    VALUES(lancamento,t,customer,ord,20);
  INSERT INTO public.itens_lancamento(tenant_id,lancamento_id,produto_nome,quantidade,preco_unitario,subtotal)
    VALUES(t,lancamento,'Item fictício',1,20,20);
  INSERT INTO public.caixas (tenant_id,operador) VALUES(t,'Teste') RETURNING id INTO caixa;
  INSERT INTO public.pdv_pagamentos (tenant_id,ordem_servico_id,caixa_id,cliente_id,metodo,status,valor,provedor,idempotency_key,confirmado_em,valor_recebido,criado_por)
    VALUES(t,ord,caixa,customer,'DINHEIRO','CONFIRMADO',20,'MANUAL','review-pay-'||ord,now(),20,a) RETURNING id INTO pagamento;
  INSERT INTO public.caixa_movimentacoes (tenant_id,caixa_id,tipo,valor,ordem_servico_id,pdv_pagamento_id,criado_por)
    VALUES(t,caixa,'ENTRADA',20,ord,pagamento,a);
  INSERT INTO public.mensagens_log (tenant_id,ordem_servico_id,evento,mensagem,telefone)
    VALUES(t,ord,'rol_teste','Mensagem fictícia','00000000000');
  INSERT INTO public.fidelidade_lancamentos(tenant_id,cliente_id,ordem_servico_id,tipo,pontos,descricao,idempotency_key)
    VALUES(t,customer,ord,'CREDITO',17,'Teste', 'review-loyalty-'||ord);
  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal2')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('anjolav.exclusao_entidades_empresa',t::text,true);
  BEGIN
    DELETE FROM public.itens_lancamento WHERE lancamento_id=lancamento;
    RAISE EXCEPTION 'Bloqueio fora da manutenção foi contornado' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN NULL; END;
  PERFORM set_config('anjolav.exclusao_entidades_empresa','',true);
  review := public.esvaziar_entidades(t,chosen);
  IF NOT (review->'impedimentos' @> '[{"vinculo":"mensagens_log_eventos"},{"vinculo":"pdv_pagamentos"},{"vinculo":"fidelidade_lancamentos"}]'::jsonb) THEN
    RAISE EXCEPTION 'A revisão omitiu vínculos: %',review;
  END IF;
  BEGIN
    PERFORM public.esvaziar_entidades(t,extras);
    RAISE EXCEPTION 'Exclusão isolada permitida';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  expanded := public.esvaziar_entidades(t,chosen||extras);
  IF (expanded->>'total')::int<>10 OR jsonb_array_length(expanded->'impedimentos')<>0 THEN
    RAISE EXCEPTION 'Revisão ampliada incorreta: %',expanded;
  END IF;
  BEGIN
    PERFORM public.esvaziar_entidades(t,chosen||extras,review->>'revisao','EXCLUIR');
    RAISE EXCEPTION 'Confirmou uma seleção diferente da revisada';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  EXECUTE 'RESET ROLE';
  INSERT INTO public.fidelidade_lancamentos(tenant_id,cliente_id,tipo,pontos,descricao,idempotency_key)
    VALUES(t,customer,'CREDITO',1,'Não relacionado', 'unrelated-'||ord);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.esvaziar_entidades(t,chosen||extras);
    RAISE EXCEPTION 'Aceitou pontos fora dos ROLs';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  EXECUTE 'RESET ROLE';
  DELETE FROM public.fidelidade_lancamentos WHERE tenant_id=t AND ordem_servico_id IS NULL;
  EXECUTE 'SET LOCAL ROLE authenticated';
  expanded := public.esvaziar_entidades(t,chosen||extras);
  PERFORM public.esvaziar_entidades(t,chosen||extras,expanded->>'revisao','EXCLUIR');
  IF (public.esvaziar_entidades(t,chosen||extras)->>'total')::int<>0 THEN RAISE EXCEPTION 'Exclusão incompleta'; END IF;
  EXECUTE 'RESET ROLE';
  IF NOT EXISTS(SELECT FROM public.clientes WHERE id=customer AND tenant_id=t)
    OR NOT EXISTS(SELECT FROM public.produtos WHERE id=product AND tenant_id=t)
    OR (SELECT count(*) FROM public.audit_events WHERE tenant_id=t AND old_data->>'origem'='manutencao_entidades')<>10 THEN
    RAISE EXCEPTION 'Entidade desmarcada ou auditoria incorreta';
  END IF;
END;
$test$;
ROLLBACK;
SELECT 'Seleção real reproduzida com dados fictícios, exclusão integral confirmada e revertida' AS resultado;
