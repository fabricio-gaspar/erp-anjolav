-- Run as project migration administrator. All fixtures and audit rows roll back.
BEGIN;
DO $test$
DECLARE
  t uuid := gen_random_uuid(); other_t uuid := gen_random_uuid();
  a uuid := gen_random_uuid(); m uuid := gen_random_uuid(); supplier uuid;
  review jsonb; result jsonb;
  chosen text[] := ARRAY['fornecedores','contas_pagar'];
BEGIN
  INSERT INTO public.tenants(id,nome,slug) VALUES
    (t,'Teste de manutenção','batch-test-'||t),(other_t,'Isolamento','batch-test-'||other_t);
  INSERT INTO auth.users(id) VALUES(a),(m);
  INSERT INTO public.tenant_memberships(tenant_id,user_id,role,enabled,is_active)
    VALUES(t,a,'admin',true,true),(t,m,'member',true,true);
  INSERT INTO public.fornecedores(tenant_id,nome) VALUES(t,'Exclusão fictícia') RETURNING id INTO supplier;
  INSERT INTO public.contas_pagar(tenant_id,fornecedor_id,descricao,valor,vencimento)
    VALUES(t,supplier,'Vínculo fictício',1,current_date),(other_t,NULL,'Outra empresa',2,current_date);
  INSERT INTO public.eventos_agenda(tenant_id,titulo,data_evento) VALUES(t,'Entidade desmarcada',current_date);
  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal2')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  BEGIN
    PERFORM public.esvaziar_entidades(other_t,chosen);
    RAISE EXCEPTION 'Falha no isolamento';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.esvaziar_entidades(t,ARRAY['modulo_permissoes']);
    RAISE EXCEPTION 'Tabela protegida aceita';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  review := public.esvaziar_entidades(t,ARRAY['fornecedores']);
  IF NOT (review->'impedimentos' @> '[{"entidade":"fornecedores","vinculo":"contas_pagar"}]'::jsonb) THEN
    RAISE EXCEPTION 'Vínculo omitido';
  END IF;
  BEGIN
    PERFORM public.esvaziar_entidades(t,ARRAY['fornecedores'],review->>'revisao','EXCLUIR');
    RAISE EXCEPTION 'Exclusão de entidade vinculada permitida';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  review := public.esvaziar_entidades(t,chosen);
  IF review->'contagens' <> '{"fornecedores":1,"contas_pagar":1}'::jsonb OR jsonb_array_length(review->'impedimentos')<>0 THEN
    RAISE EXCEPTION 'Falha nas quantidades: %',review;
  END IF;
  EXECUTE 'RESET ROLE';
  INSERT INTO public.contas_pagar(tenant_id,descricao,valor,vencimento) VALUES(t,'Novo registro',3,current_date);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.esvaziar_entidades(t,chosen,review->>'revisao','EXCLUIR');
    RAISE EXCEPTION 'Revisão desatualizada aceita';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  review := public.esvaziar_entidades(t,chosen);
  result := public.esvaziar_entidades(t,chosen,review->>'revisao','EXCLUIR');
  IF (result->>'total')::integer<>3 THEN RAISE EXCEPTION 'Total incorreto'; END IF;
  EXECUTE 'RESET ROLE';
  IF EXISTS(SELECT FROM public.fornecedores WHERE tenant_id=t) OR EXISTS(SELECT FROM public.contas_pagar WHERE tenant_id=t)
    OR NOT EXISTS(SELECT FROM public.eventos_agenda WHERE tenant_id=t)
    OR NOT EXISTS(SELECT FROM public.contas_pagar WHERE tenant_id=other_t)
    OR (SELECT count(*) FROM public.audit_events WHERE tenant_id=t AND old_data->>'origem'='manutencao_entidades')<>2 THEN
    RAISE EXCEPTION 'Falha nos efeitos ou na auditoria';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',m::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',m,'role','authenticated')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.esvaziar_entidades(t,chosen);
    RAISE EXCEPTION 'Membro sem administração autorizado';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';
END;
$test$;
ROLLBACK;
SELECT 'Exclusão multientidade, permissões, vínculos, revisão e isolamento validados' AS resultado;
