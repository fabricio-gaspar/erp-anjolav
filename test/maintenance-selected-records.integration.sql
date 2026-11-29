-- All fixtures, role changes and audit rows are confined to this transaction.
BEGIN;
DO $test$
DECLARE
  empresa uuid := gen_random_uuid();
  outra uuid := gen_random_uuid();
  admin_id uuid := gen_random_uuid();
  membro uuid := gen_random_uuid();
  ids uuid[] := ARRAY[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  externo uuid := gen_random_uuid();
  cliente uuid := gen_random_uuid();
  entidades text[];
  tabela text;
  total integer;
BEGIN
  INSERT INTO public.tenants(id,nome,slug) VALUES (empresa,'Seleção QA','sel-'||empresa),(outra,'Outra QA','sel-'||outra);
  INSERT INTO auth.users(id) VALUES(admin_id),(membro);
  INSERT INTO public.tenant_memberships(tenant_id,user_id,role,enabled,is_active)
    VALUES(empresa,admin_id,'admin',true,true),(empresa,membro,'member',true,true);
  INSERT INTO public.fornecedores(id,tenant_id,nome) SELECT id,empresa,'Fornecedor de teste' FROM unnest(ids) id;
  INSERT INTO public.fornecedores(id,tenant_id,nome) VALUES(externo,outra,'Outra empresa');
  INSERT INTO public.produtos(id,tenant_id,nome,preco) SELECT id,empresa,'Produto de teste',1 FROM unnest(ids) id;
  INSERT INTO public.eventos_agenda(id,tenant_id,titulo,data_evento) SELECT id,empresa,'Evento de teste',current_date FROM unnest(ids) id;
  INSERT INTO public.clientes(id,tenant_id,razao_social,classificacao) VALUES(cliente,empresa,'Cliente QA','industrial');
  INSERT INTO public.enderecos_clientes(id,tenant_id,cliente_id,nome,logradouro,cidade,uf,principal,ativo)
    SELECT id,empresa,cliente,'Endereço QA','Rua Teste','São Paulo','SP',id=ids[1],true FROM unnest(ids) id;
  INSERT INTO public.contas_pagar(tenant_id,fornecedor_id,descricao,valor,vencimento) VALUES(empresa,ids[3],'Vínculo QA',1,current_date);
  PERFORM set_config('request.jwt.claim.sub',admin_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal2')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  entidades := public.entidades_exclusao_seletiva(empresa);
  IF NOT ARRAY['produtos','fornecedores','eventos_agenda','clientes','ordens_servico'] <@ entidades
    OR entidades && ARRAY['funcionarios','modulo_permissoes','caixa_movimentacoes'] THEN RAISE EXCEPTION 'Catálogo incorreto: %',entidades; END IF;
  FOREACH tabela IN ARRAY entidades LOOP
    IF tabela NOT IN ('clientes','ordens_servico','agendamentos','orcamentos') THEN
      PERFORM * FROM public.listar_registros_manutencao(empresa,tabela,'',NULL,NULL,0);
    END IF;
  END LOOP;
  BEGIN
    PERFORM public.excluir_registros_manutencao(empresa,'fornecedores',ARRAY[ids[1],ids[3]],'EXCLUIR');
    RAISE EXCEPTION 'O vínculo deveria bloquear o lote';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    PERFORM public.excluir_registros_manutencao(empresa,'fornecedores',ARRAY[ids[1],externo],'EXCLUIR');
    RAISE EXCEPTION 'Uma seleção entre empresas foi aceita';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN
    PERFORM public.excluir_registros_manutencao(empresa,'produtos',ids,'');
    RAISE EXCEPTION 'Confirmação obrigatória';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.excluir_registros_manutencao(empresa,'eventos_agenda',array_fill(ids[1],ARRAY[51]),'EXCLUIR');
    RAISE EXCEPTION 'Limite excedido';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  FOREACH tabela IN ARRAY ARRAY['produtos','fornecedores','eventos_agenda'] LOOP
    SELECT count(*) FROM public.listar_registros_manutencao(empresa,tabela,'de teste',current_date-1,current_date+1,0) INTO total;
    IF total<>3 THEN RAISE EXCEPTION 'Busca ou isolamento incorreto em %: %',tabela,total; END IF;
    total:=public.excluir_registros_manutencao(empresa,tabela,ids[1:2],'EXCLUIR');
    IF total<>2 THEN RAISE EXCEPTION 'Contagem inválida'; END IF;
    IF (SELECT array_agg(id) FROM public.listar_registros_manutencao(empresa,tabela,'',NULL,NULL,0)) IS DISTINCT FROM ARRAY[ids[3]]
      THEN RAISE EXCEPTION 'Seleção incorreta em %',tabela; END IF;
  END LOOP;
  total:=public.excluir_registros_manutencao(empresa,'enderecos_clientes',ids[1:2],'EXCLUIR');
  IF total<>2
    OR NOT EXISTS(SELECT FROM public.enderecos_clientes WHERE id=ids[3] AND principal) THEN
    RAISE EXCEPTION 'Falha ao promover o endereço ativo restante';
  END IF;
  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM public.audit_events WHERE tenant_id=empresa AND old_data->>'origem'='manutencao')<>8
    OR NOT EXISTS(SELECT FROM public.fornecedores WHERE id=externo AND tenant_id=outra) THEN RAISE EXCEPTION 'Falha de auditoria ou isolamento'; END IF;
  PERFORM set_config('request.jwt.claim.sub',membro::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',membro,'role','authenticated','aal','aal2')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.excluir_registros_manutencao(empresa,'produtos',ARRAY[ids[3]],'EXCLUIR');
    RAISE EXCEPTION 'Membro sem administração autorizado';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';
END;
$test$;
ROLLBACK;
