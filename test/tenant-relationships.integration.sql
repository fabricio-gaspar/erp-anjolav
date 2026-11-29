-- Run against an isolated Supabase database; fixtures and audit entries roll back.
BEGIN;
DO $test$
DECLARE
  t uuid:=gen_random_uuid(); other_t uuid:=gen_random_uuid(); admin_id uuid:=gen_random_uuid();
  client uuid:=gen_random_uuid(); emp uuid:=gen_random_uuid(); other_emp uuid:=gen_random_uuid();
  beneficio uuid:=gen_random_uuid(); other_beneficio uuid:=gen_random_uuid();
  folha uuid:=gen_random_uuid(); beneficio_folha uuid:=gen_random_uuid(); other_bill uuid:=gen_random_uuid();
  other_invoice uuid:=gen_random_uuid(); other_message uuid:=gen_random_uuid(); parent_message uuid:=gen_random_uuid();
  child_message uuid:=gen_random_uuid(); other_location uuid:=gen_random_uuid(); stock uuid:=gen_random_uuid();
  movement uuid:=gen_random_uuid(); other_client uuid:=gen_random_uuid(); other_schedule uuid:=gen_random_uuid();
  order_id uuid:=gen_random_uuid(); review jsonb; chosen text[]:=ARRAY['mensagens_log','mensagens_log_eventos'];
BEGIN
 INSERT INTO public.tenants(id,nome,slug) VALUES(t,'Relações QA','rel-'||t),(other_t,'Outra QA','rel-'||other_t);
 INSERT INTO auth.users(id) VALUES(admin_id);
 INSERT INTO public.tenant_memberships(tenant_id,user_id,role,enabled,is_active) VALUES(t,admin_id,'admin',true,true);
 INSERT INTO public.clientes(id,tenant_id,razao_social,classificacao) VALUES(client,t,'Cliente QA','residencial'),(other_client,other_t,'Outro QA','residencial');
 INSERT INTO public.funcionarios(id,tenant_id,nome,login,cargo) VALUES(emp,t,'Funcionário QA','qa-'||emp,'Teste'),(other_emp,other_t,'Outro QA','qa-'||other_emp,'Teste');
 INSERT INTO public.beneficios_catalogo(id,tenant_id,nome) VALUES(beneficio,t,'Benefício QA'),(other_beneficio,other_t,'Benefício QA');
 INSERT INTO public.contas_pagar(id,tenant_id,descricao,valor,vencimento) VALUES(other_bill,other_t,'Conta QA',1,current_date);
 INSERT INTO public.folha_pagamento(id,tenant_id,funcionario_id,competencia) VALUES(folha,t,emp,current_date);
 INSERT INTO public.folha_beneficios(id,tenant_id,folha_id,funcionario_id,beneficio_id,nome) VALUES(beneficio_folha,t,folha,emp,beneficio,'Benefício QA');
 INSERT INTO public.faturas(id,tenant_id,cliente_id,periodo_inicio,periodo_fim) VALUES(other_invoice,other_t,other_client,current_date,current_date);
 INSERT INTO public.mensagens_log(id,tenant_id,evento,mensagem,telefone) VALUES(other_message,other_t,'teste','QA','0000000000'),(parent_message,t,'teste','QA','0000000000');
 INSERT INTO public.mensagens_log(id,tenant_id,evento,mensagem,telefone,manual_parent_id) VALUES(child_message,t,'teste','QA','0000000000',parent_message);
 INSERT INTO public.estoque_locais(id,tenant_id,codigo,nome) VALUES(other_location,other_t,'QA','Local QA');
 INSERT INTO public.estoque_produtos(id,tenant_id,nome) VALUES(stock,t,'Produto QA');
 INSERT INTO public.movimentacoes_estoque(id,tenant_id,estoque_produto_id,quantidade,tipo) VALUES(movement,t,stock,1,'entrada');
 INSERT INTO public.agendamentos(id,tenant_id,cliente_id,data,tipo) VALUES(other_schedule,other_t,other_client,current_date,'retirada');
 INSERT INTO public.ordens_servico(id,tenant_id,cliente_id,numero) VALUES(order_id,t,client,'');
 BEGIN UPDATE public.folha_beneficios SET beneficio_id=other_beneficio WHERE id=beneficio_folha; RAISE EXCEPTION 'benefício entre empresas'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN UPDATE public.folha_beneficios SET funcionario_id=other_emp WHERE id=beneficio_folha; RAISE EXCEPTION 'funcionário entre empresas'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN UPDATE public.folha_pagamento SET conta_pagar_id=other_bill WHERE id=folha; RAISE EXCEPTION 'conta entre empresas'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN UPDATE public.mensagens_log SET fatura_id=other_invoice WHERE id=parent_message; RAISE EXCEPTION 'fatura entre empresas'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN UPDATE public.mensagens_log SET manual_parent_id=other_message WHERE id=child_message; RAISE EXCEPTION 'mensagem entre empresas'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN UPDATE public.movimentacoes_estoque SET local_origem_id=other_location WHERE id=movement; RAISE EXCEPTION 'origem entre empresas'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN UPDATE public.movimentacoes_estoque SET local_destino_id=other_location WHERE id=movement; RAISE EXCEPTION 'destino entre empresas'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN UPDATE public.ordens_servico SET agendamento_id=other_schedule WHERE id=order_id; RAISE EXCEPTION 'agendamento entre empresas'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',admin_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal2')::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 review:=public.esvaziar_entidades(t,chosen);
 IF jsonb_array_length(review->'impedimentos')<>0 THEN RAISE EXCEPTION 'Autovínculo bloqueou limpeza da própria entidade: %',review; END IF;
 PERFORM public.esvaziar_entidades(t,chosen,review->>'revisao','EXCLUIR');
 EXECUTE 'RESET ROLE';
 IF EXISTS(SELECT FROM public.mensagens_log WHERE tenant_id=t) OR NOT EXISTS(SELECT FROM public.mensagens_log WHERE id=other_message) THEN RAISE EXCEPTION 'Falha na limpeza ou isolamento'; END IF;
END;
$test$;
ROLLBACK;
