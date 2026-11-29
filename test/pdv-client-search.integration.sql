-- Cenários fictícios de busca. Executar em homologação e reverter o conjunto.
\set ON_ERROR_STOP on
BEGIN;
DO $test$
DECLARE
 t uuid:=gen_random_uuid(); outro uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); f uuid; c uuid; n int;
BEGIN
 INSERT INTO public.tenants(id,nome,slug) VALUES(t,'Busca local','busca-'||t),(outro,'Outra empresa','busca-'||outro);
 INSERT INTO auth.users(id) VALUES(u);
 INSERT INTO public.tenant_memberships(tenant_id,user_id,role,enabled,is_active) VALUES(t,u,'admin',true,true);
 INSERT INTO public.funcionarios(tenant_id,user_id,nome,login,cargo,ativo) VALUES(t,u,'Operador','busca-'||u,'atendente',true) RETURNING id INTO f;
 INSERT INTO public.area_permissoes(tenant_id,user_id,area) VALUES(t,u,'residencial'),(t,u,'industrial');
 INSERT INTO public.modulo_permissoes(tenant_id,funcionario_id,modulo_key,tem_acesso) VALUES(t,f,'clientes',true),(t,f,'caixa',true)
   ON CONFLICT(funcionario_id,modulo_key) DO UPDATE SET tem_acesso=true;
 INSERT INTO public.clientes(tenant_id,classificacao,razao_social,nome_fantasia,telefone,ativo)
   VALUES(t,'residencial','Ágata Lavanderia','Oficina Ágata','(11) 98765-4321',true) RETURNING id INTO c;
 INSERT INTO public.clientes(tenant_id,classificacao,razao_social,ativo)
   VALUES(t,'industrial','Ágata Industrial',true),(outro,'residencial','Ágata Externa',true),(t,'domestico','Ágata Inativa',false);
 INSERT INTO public.clientes(tenant_id,classificacao,razao_social,ativo) SELECT t,'residencial','Lote Lavanderia '||i,true FROM generate_series(1,25)i;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (SELECT array_agg(id) FROM public.buscar_clientes_pdv(t,'residencial','agata')) IS DISTINCT FROM ARRAY[c]
   OR (SELECT array_agg(id) FROM public.buscar_clientes_pdv(t,'residencial','1198765')) IS DISTINCT FROM ARRAY[c]
   OR (SELECT count(*) FROM public.buscar_clientes_pdv(t,'industrial','agata'))<>1
   OR EXISTS (SELECT FROM public.buscar_clientes_pdv(outro,'residencial','agata'))
   OR EXISTS (SELECT FROM public.buscar_clientes_pdv(t,'residencial','   '))
   OR (SELECT count(*) FROM public.buscar_clientes_pdv(t,'residencial','lote'))<>20 THEN RAISE EXCEPTION 'Escopo, limite ou normalização da busca incorretos'; END IF;
 IF has_function_privilege('anon','public.buscar_clientes_pdv(uuid,text,text)','EXECUTE')
    OR has_table_privilege('anon','private.pdv_cliente_termos','SELECT')
    OR has_table_privilege('authenticated','private.pdv_cliente_termos','INSERT')
    THEN RAISE EXCEPTION 'Permissão indevida no índice de busca'; END IF;
 EXECUTE 'RESET ROLE';
 UPDATE public.clientes SET razao_social='Novo Nome',nome_fantasia=NULL,telefone=NULL WHERE id=c;
 IF EXISTS (SELECT FROM private.pdv_cliente_termos WHERE cliente_id=c AND chave IN ('agata','11987654321')) THEN RAISE EXCEPTION 'Termo antigo conservado'; END IF;
 UPDATE public.clientes SET ativo=false WHERE id=c;
 IF EXISTS (SELECT FROM private.pdv_cliente_termos WHERE cliente_id=c) THEN RAISE EXCEPTION 'Índice de cliente inativo'; END IF;
 UPDATE public.clientes SET ativo=true WHERE id=c;
 DELETE FROM public.clientes WHERE id=c;
 IF EXISTS (SELECT FROM private.pdv_cliente_termos WHERE cliente_id=c) THEN RAISE EXCEPTION 'Índice de cliente excluído'; END IF;
END;
$test$;
ROLLBACK;
