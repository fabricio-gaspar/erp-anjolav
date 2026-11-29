-- Executar em homologação. Todos os registros são revertidos.
\set ON_ERROR_STOP on
BEGIN;
DO $test$
DECLARE
  tenant uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  employee uuid;
  product uuid;
  location uuid;
  movement jsonb;
  replay jsonb;
BEGIN
  INSERT INTO public.tenants(id,nome,slug) VALUES (tenant,'Lavanderia de teste','stock-'||tenant);
  INSERT INTO auth.users(id) VALUES(actor);
  INSERT INTO public.tenant_memberships(tenant_id,user_id,role,enabled,is_active) VALUES(tenant,actor,'admin',true,true);
  INSERT INTO public.funcionarios(tenant_id,user_id,nome,login,cargo,ativo) VALUES(tenant,actor,'Estoquista','stock-'||actor,'atendente',true) RETURNING id INTO employee;
  INSERT INTO public.modulo_permissoes(tenant_id,funcionario_id,modulo_key,tem_acesso) VALUES(tenant,employee,'produtos',true)
    ON CONFLICT (funcionario_id,modulo_key) DO UPDATE SET tem_acesso=true;
  INSERT INTO public.estoque_produtos(tenant_id,nome) VALUES(tenant,'Detergente') RETURNING id INTO product;
  INSERT INTO public.estoque_locais(tenant_id,codigo,nome) VALUES(tenant,'Q1','Almoxarifado') RETURNING id INTO location;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.registrar_movimentacao_estoque_local(product,'entrada',10,'Recebimento',NULL,2,location,'q-10');
  PERFORM public.registrar_movimentacao_estoque_local(product,'entrada',5,'Reposição',NULL,2,location,'q-5');
  movement := public.registrar_movimentacao_estoque_local(product,'saida',3,'Lavagem',NULL,NULL,location,'q-3');
  replay := public.registrar_movimentacao_estoque_local(product,'saida',3,'Lavagem',NULL,NULL,location,'q-3');
  IF movement->>'id' IS DISTINCT FROM replay->>'id' OR (movement->>'saldo_local_posterior')::numeric IS DISTINCT FROM 12
    OR (movement->>'funcionario_id')::uuid IS DISTINCT FROM employee THEN RAISE EXCEPTION 'Saída ou repetição divergente'; END IF;
  BEGIN
    PERFORM public.registrar_movimentacao_estoque_local(product,'saida',13,'Lavagem',NULL,NULL,location,'q-13');
    RAISE EXCEPTION 'Retirada superior ao saldo aceita';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Saldo insuficiente%' THEN RAISE; END IF;
  END;
  EXECUTE 'RESET ROLE';
  IF (SELECT quantidade_atual FROM public.estoque_produtos WHERE id=product) IS DISTINCT FROM 12
    OR (SELECT quantidade FROM public.estoque_saldos WHERE estoque_produto_id=product AND estoque_local_id=location) IS DISTINCT FROM 12
    OR (SELECT count(*) FROM public.movimentacoes_estoque WHERE estoque_produto_id=product) <> 3 THEN
    RAISE EXCEPTION 'Saldo geral, local ou histórico incorreto';
  END IF;
END;
$test$;
ROLLBACK;
