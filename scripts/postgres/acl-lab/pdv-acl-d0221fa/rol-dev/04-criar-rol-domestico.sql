\set ON_ERROR_STOP on
-- Apply by psql in the isolated PostgreSQL 17 clone after reviewing README.md.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $prerequisites$
DECLARE
  relation regclass;
BEGIN
  IF (current_database() <> 'anjolav_dev_proprio' AND current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$')
     OR current_setting('anjolav.acl_clone_guard', true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO' THEN
    RAISE EXCEPTION 'Selecione um clone DEV isolado e confirme o marcador do clone';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anjolav_api' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls)
     OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anjolav_context_owner' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls)
     OR EXISTS (SELECT FROM pg_roles WHERE rolname = 'anjolav_domestic_rol_owner') THEN
    RAISE EXCEPTION 'Papéis da API/contexto ausentes ou inseguros, ou instalação do ROL já existente';
  END IF;
  IF EXISTS (
    SELECT FROM pg_roles r CROSS JOIN pg_namespace n
    WHERE n.nspname IN ('public','private','auth')
      AND NOT r.rolsuper AND r.rolname <> 'pg_database_owner'
      AND has_schema_privilege(r.oid,n.oid,'CREATE')
  ) THEN
    RAISE EXCEPTION 'Schema usado pelos gatilhos permite CREATE a um papel não administrador';
  END IF;
  FOREACH relation IN ARRAY ARRAY[
    'public.clientes','public.funcionarios','public.produtos','public.precos_especiais',
    'public.configuracoes_pagamento_cliente','public.pdv_capacidades_diarias',
    'public.pdv_capacidade_configuracoes','public.ordens_servico','public.itens_ordem_servico',
    'public.lancamentos','public.audit_events','public.historico_producao'
  ]::regclass[] LOOP
    IF NOT EXISTS (SELECT FROM pg_class WHERE oid=relation AND relkind='r' AND relrowsecurity) THEN
      RAISE EXCEPTION 'RLS necessária em %', relation;
    END IF;
    IF EXISTS (SELECT FROM pg_policy WHERE polrelid=relation AND 0=ANY(polroles)) THEN
      RAISE EXCEPTION 'Revise a policy PUBLIC em % antes de instalar', relation;
    END IF;
  END LOOP;
  IF (
    SELECT count(*) FROM pg_index i JOIN pg_class idx ON idx.oid=i.indexrelid
    WHERE i.indrelid='public.ordens_servico'::regclass AND i.indisunique AND i.indisvalid
      AND ((idx.relname='uq_ordens_servico_pdv_idempotency_key'
            AND pg_get_indexdef(i.indexrelid,1,true)='pdv_idempotency_key'
            AND i.indnkeyatts=1 AND pg_get_expr(i.indpred,i.indrelid)='(pdv_idempotency_key IS NOT NULL)')
        OR (idx.relname='uq_ordens_servico_tenant_numero' AND i.indpred IS NULL AND i.indnkeyatts=2
            AND pg_get_indexdef(i.indexrelid,1,true)='tenant_id' AND pg_get_indexdef(i.indexrelid,2,true)='numero'))
  ) <> 2 THEN
    RAISE EXCEPTION 'Índices únicos de chave e numeração do ROL ausentes ou divergentes';
  END IF;
  IF (
    SELECT count(*) FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE t.tgrelid IN ('public.ordens_servico'::regclass,'public.itens_ordem_servico'::regclass)
      AND t.tgenabled IN ('O','A') AND t.tgname='audit_mutation'
      AND t.tgtype=29 AND t.tgqual IS NULL AND p.oid='private.write_audit_event()'::regprocedure
      AND p.prosecdef AND md5(pg_get_functiondef(p.oid))='a2ba3fc4d974e2885c54527d1473437d'
      AND has_schema_privilege(p.proowner,'auth','USAGE')
      AND has_function_privilege(p.proowner,'auth.uid()','EXECUTE')
      AND has_function_privilege(p.proowner,'private.redact_audit_data(jsonb)','EXECUTE')
      AND has_table_privilege(p.proowner,'public.audit_events','INSERT')
  ) <> 2 THEN
    RAISE EXCEPTION 'Reconcilie os gatilhos de auditoria de ordens e itens com um owner autorizado';
  END IF;
  IF NOT EXISTS (
    SELECT FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE t.tgrelid='public.ordens_servico'::regclass AND t.tgenabled IN ('O','A')
      AND t.tgtype=7 AND t.tgfoid='public.generate_os_number()'::regprocedure AND NOT p.prosecdef
  ) THEN
    RAISE EXCEPTION 'Numeração original invoker do ROL indisponível';
  END IF;
END
$prerequisites$;

CREATE ROLE anjolav_domestic_rol_owner NOLOGIN NOINHERIT;
GRANT USAGE ON SCHEMA auth, public, private TO anjolav_domestic_rol_owner;
GRANT EXECUTE ON FUNCTION auth.uid(), private.current_tenant_id(),
  private.has_any_module_access(text[]), private.can_access_area(text)
  TO anjolav_domestic_rol_owner;

-- The role can read the tenant's order numbers for the original generator.
-- It cannot update orders, touch financial writes, or be assumed by the API.
GRANT SELECT (id,tenant_id,cliente_id,numero,origem,operation_type,data_previsao_entrega,status,
  status_pagamento,condicao_pagamento,valor_total,pdv_idempotency_key,pdv_request_hash,data_retirada,
  capacidade_limite_snapshot,capacidade_reservada)
  ON public.ordens_servico TO anjolav_domestic_rol_owner;
GRANT INSERT (numero,tenant_id,cliente_id,atendente_id,data_retirada,data_previsao_entrega,
  status,prioridade,observacoes,valor_total,valor_desconto,status_pagamento,valor_pago,
  pago_na_entrada,urgente,percentual_urgencia,origem,operation_type,pdv_idempotency_key,
  pdv_request_hash,condicao_pagamento,condicoes_comerciais,tabela_preco_tipo_snapshot,
  capacidade_reservada,capacidade_limite_snapshot,capacidade_excecao,recebimento_modalidade,
  entrega_modalidade,taxa_entrega)
  ON public.ordens_servico TO anjolav_domestic_rol_owner;
GRANT SELECT (id,tenant_id,ordem_servico_id,quantidade),
  INSERT (tenant_id,ordem_servico_id,produto_id,quantidade,preco_unitario,subtotal,
    cor_item,marca_item,avarias,posicao_prateleira,observacoes,operation_type)
  ON public.itens_ordem_servico TO anjolav_domestic_rol_owner;
GRANT SELECT (id,tenant_id,ativo,classificacao,tabela_preco_tipo), UPDATE (id)
  ON public.clientes TO anjolav_domestic_rol_owner;
GRANT SELECT (id,tenant_id,status,unidade,unidade_negocio,tabelas_preco,preco), UPDATE (id)
  ON public.produtos TO anjolav_domestic_rol_owner;
GRANT SELECT (tenant_id,cliente_id,produto_id,preco_especial)
  ON public.precos_especiais TO anjolav_domestic_rol_owner;
GRANT SELECT (id,tenant_id,user_id,ativo,created_at)
  ON public.funcionarios TO anjolav_domestic_rol_owner;
GRANT SELECT (tenant_id,cliente_id,condicao_pagamento,forma_pagamento,tipo_faturamento,
  dia_vencimento,dia_fechamento,cnpj_emissor_id,descricao_nf_id,listar_itens_detalhados,
  observacao_faturamento,faturamento_data_base,prazo_apos_emissao_dias)
  ON public.configuracoes_pagamento_cliente TO anjolav_domestic_rol_owner;
GRANT SELECT (tenant_id,area,data,ativo,limite_carga)
  ON public.pdv_capacidades_diarias TO anjolav_domestic_rol_owner;
GRANT SELECT (tenant_id,area,ativo,limite_carga)
  ON public.pdv_capacidade_configuracoes TO anjolav_domestic_rol_owner;
GRANT SELECT (tenant_id,ordem_servico_id)
  ON public.lancamentos TO anjolav_domestic_rol_owner; -- guard_linked_pdv_items invoker
GRANT SELECT (tenant_id,actor_id,action,entity_schema,entity_table,entity_id,occurred_at)
  ON public.audit_events TO anjolav_domestic_rol_owner;
GRANT SELECT (tenant_id,ordem_servico_id,etapa_anterior,etapa_nova),
  INSERT (tenant_id,ordem_servico_id,etapa_nova,funcionario_id,observacoes,dados_formulario)
  ON public.historico_producao TO anjolav_domestic_rol_owner;

DO $policies$
DECLARE
  relation regclass;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'public.clientes','public.funcionarios','public.produtos','public.precos_especiais',
    'public.configuracoes_pagamento_cliente','public.pdv_capacidades_diarias',
    'public.pdv_capacidade_configuracoes','public.ordens_servico','public.itens_ordem_servico',
    'public.lancamentos','public.historico_producao'
  ]::regclass[] LOOP
    EXECUTE format('CREATE POLICY anjolav_domestic_rol_read ON %s FOR SELECT TO anjolav_domestic_rol_owner
      USING (tenant_id=(SELECT private.current_tenant_id()))',relation);
  END LOOP;
END
$policies$;

-- PostgreSQL requires UPDATE privilege and a USING policy for SELECT FOR SHARE.
-- WITH CHECK (false) prevents writing even the granted lock column.
CREATE POLICY anjolav_domestic_rol_lock_customer ON public.clientes FOR UPDATE TO anjolav_domestic_rol_owner
  USING (tenant_id=(SELECT private.current_tenant_id())) WITH CHECK (false);
CREATE POLICY anjolav_domestic_rol_lock_product ON public.produtos FOR UPDATE TO anjolav_domestic_rol_owner
  USING (tenant_id=(SELECT private.current_tenant_id())) WITH CHECK (false);
CREATE POLICY anjolav_domestic_rol_order_write ON public.ordens_servico FOR INSERT TO anjolav_domestic_rol_owner
  WITH CHECK (tenant_id=(SELECT private.current_tenant_id()) AND origem='residencial'
    AND operation_type='domestico' AND condicao_pagamento='retirada');
CREATE POLICY anjolav_domestic_rol_item_write ON public.itens_ordem_servico FOR INSERT TO anjolav_domestic_rol_owner
  WITH CHECK (tenant_id=(SELECT private.current_tenant_id()) AND operation_type='domestico'
    AND EXISTS (SELECT FROM public.ordens_servico o WHERE o.id=ordem_servico_id
      AND o.tenant_id=itens_ordem_servico.tenant_id AND o.operation_type='domestico' AND o.condicao_pagamento='retirada'));
CREATE POLICY anjolav_domestic_rol_audit_read ON public.audit_events FOR SELECT TO anjolav_domestic_rol_owner
  USING (tenant_id=(SELECT private.current_tenant_id()) AND actor_id=(SELECT auth.uid())
    AND action='INSERT' AND entity_schema='public' AND entity_table IN ('ordens_servico','itens_ordem_servico'));
CREATE POLICY anjolav_domestic_rol_history_write ON public.historico_producao FOR INSERT TO anjolav_domestic_rol_owner
  WITH CHECK (tenant_id=(SELECT private.current_tenant_id()) AND etapa_nova='retirada'
    AND EXISTS (SELECT FROM public.ordens_servico o WHERE o.id=ordem_servico_id
      AND o.tenant_id=historico_producao.tenant_id AND o.operation_type='domestico' AND o.condicao_pagamento='retirada'));

-- Pricing and totals: criar_venda_pdv_com_taxa (20261119120000) and validar_tabela_item_rol.
-- Scheduling and notes: criar_pedido_atendimento_v2 (20261120110000/20261126203124)
-- and consultar_capacidade_pdv (20261126195000). Write the intake fields on INSERT
-- so the audit event and all original triggers see the complete initial order.
CREATE FUNCTION private.criar_rol_domestico(
  _tenant uuid, _cliente uuid, _entrega date, _retirada date, _urgente boolean,
  _percentual numeric, _desconto numeric, _observacoes text, _itens jsonb, _chave text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_atendente uuid;
  v_order record;
  v_replay boolean := false;
  v_hash text;
  v_collision text;
  v_tabela text;
  v_config jsonb;
  v_intake date := coalesce(_retirada,current_date);
  v_item jsonb;
  v_product record;
  v_qty numeric;
  v_preco numeric;
  v_subtotal numeric;
  v_items jsonb := '[]';
  v_requested numeric := 0;
  v_reserved numeric := 0;
  v_limit numeric;
  v_total_itens numeric := 0;
  v_total numeric;
BEGIN
  IF v_actor IS NULL OR _tenant IS NULL OR _tenant IS DISTINCT FROM private.current_tenant_id()
     OR private.can_access_area('residencial') IS NOT TRUE
     OR private.has_any_module_access(ARRAY['caixa']) IS NOT TRUE THEN
    RAISE EXCEPTION 'Acesso ao atendimento negado' USING ERRCODE='P4D03';
  END IF;
  SELECT f.id INTO v_atendente FROM public.funcionarios f
  WHERE f.tenant_id=_tenant AND f.user_id=v_actor AND f.ativo
  ORDER BY f.created_at,f.id LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Atendente indisponível' USING ERRCODE='P4D03';
  END IF;
  IF _cliente IS NULL OR _entrega IS NULL OR _urgente IS NULL
     OR _percentual IS NULL OR _percentual NOT BETWEEN 0 AND 100 OR round(_percentual,2) <> _percentual
     OR (NOT _urgente AND _percentual<>0)
     OR _desconto IS NULL OR _desconto NOT BETWEEN 0 AND 9999999.99 OR round(_desconto,2) <> _desconto
     OR length(_observacoes)>500 OR _chave IS NULL OR _chave !~ '^[A-Za-z0-9:._-]{8,180}$'
     OR jsonb_typeof(_itens) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Dados do ROL inválidos' USING ERRCODE='P4D04';
  END IF;
  IF jsonb_array_length(_itens) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'A venda deve possuir entre 1 e 200 itens' USING ERRCODE='P4D04';
  END IF;

  -- Same lock order as the source: capacity date, then raw key. The existing
  -- unique index is the final arbiter even for writers using a different lock.
  PERFORM pg_advisory_xact_lock(hashtextextended(_tenant::text || ':residencial:' || _entrega::text,0));
  PERFORM pg_advisory_xact_lock(hashtextextended(_chave,0));
  v_hash := 'domestico:v1:' || encode(sha256(convert_to(jsonb_build_array(
    _tenant,v_actor,_cliente,_entrega,_retirada,_urgente,_percentual,_desconto,_observacoes,_itens
  )::text,'UTF8')),'hex');

  SELECT coalesce(nullif(c.tabela_preco_tipo,''),'padrao') INTO v_tabela
  FROM public.clientes c WHERE c.id=_cliente AND c.tenant_id=_tenant
    AND c.ativo AND c.classificacao IN ('domestico','residencial') FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cliente indisponível' USING ERRCODE='P4D01';
  END IF;

  SELECT id,numero,valor_total,status_pagamento,data_previsao_entrega,data_retirada,
    capacidade_reservada,capacidade_limite_snapshot,pdv_request_hash,cliente_id,origem,operation_type
    INTO v_order FROM public.ordens_servico WHERE tenant_id=_tenant AND pdv_idempotency_key=_chave;
  IF FOUND THEN
    IF v_order.pdv_request_hash IS DISTINCT FROM v_hash OR v_order.cliente_id IS DISTINCT FROM _cliente
       OR v_order.origem IS DISTINCT FROM 'residencial' OR v_order.operation_type IS DISTINCT FROM 'domestico' THEN
      RAISE EXCEPTION 'Chave já utilizada em outro atendimento' USING ERRCODE='P4D02';
    END IF;
    v_replay := true;
    v_reserved := NULL; -- The previous aggregate is not persisted by the source.
  ELSE
    IF v_intake < current_date OR _entrega < v_intake THEN
      RAISE EXCEPTION 'A previsão de entrega deve ser igual ou posterior ao recebimento, a partir de hoje' USING ERRCODE='P4D04';
    END IF;
    IF _desconto>0 AND private.has_any_module_access(ARRAY['alterar_condicoes_comerciais']) IS NOT TRUE THEN
      RAISE EXCEPTION 'Sem permissão para conceder desconto' USING ERRCODE='P4D03';
    END IF;
    SELECT to_jsonb(cfg) INTO v_config FROM (
      SELECT condicao_pagamento,forma_pagamento,tipo_faturamento,dia_vencimento,dia_fechamento,
        cnpj_emissor_id,descricao_nf_id,listar_itens_detalhados,observacao_faturamento,
        faturamento_data_base,prazo_apos_emissao_dias
      FROM public.configuracoes_pagamento_cliente WHERE tenant_id=_tenant AND cliente_id=_cliente
    ) cfg;
    IF coalesce(v_config->>'condicao_pagamento','retirada') <> 'retirada' THEN
      RAISE EXCEPTION 'O cadastro do cliente precisa permitir pagamento na retirada' USING ERRCODE='P4D04';
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(_itens) LOOP
      IF jsonb_typeof(v_item) <> 'object'
         OR coalesce(v_item->>'produto_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
         OR jsonb_typeof(v_item->'quantidade') IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION 'Item do ROL inválido' USING ERRCODE='P4D04';
      END IF;
      v_qty := (v_item->>'quantidade')::numeric;
      IF v_qty<=0 OR v_qty>999 OR round(v_qty,3)<>v_qty THEN
        RAISE EXCEPTION 'Quantidade inválida. Use até três casas decimais' USING ERRCODE='P4D04';
      END IF;
      SELECT p.id,p.unidade,p.preco INTO v_product FROM public.produtos p
      WHERE p.id=(v_item->>'produto_id')::uuid AND p.tenant_id=_tenant AND p.status='ativo'
        AND (p.unidade_negocio IN ('ID2','ambos') OR p.unidade_negocio IS NULL)
        AND v_tabela=ANY(coalesce(p.tabelas_preco,ARRAY[]::text[])) FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Produto indisponível para a tabela de preços do cliente' USING ERRCODE='P4D04';
      END IF;
      IF lower(coalesce(v_product.unidade,'un')) NOT IN ('kg','m','mt','metro','metros','m²','m2','litro','l')
         AND trunc(v_qty)<>v_qty THEN
        RAISE EXCEPTION 'Este produto exige quantidade inteira' USING ERRCODE='P4D04';
      END IF;
      v_preco := v_product.preco;
      IF v_tabela='personalizada' THEN
        SELECT pe.preco_especial INTO v_preco FROM public.precos_especiais pe
        WHERE pe.tenant_id=_tenant AND pe.cliente_id=_cliente AND pe.produto_id=v_product.id;
      END IF;
      IF v_preco IS NULL OR v_preco<0 THEN
        RAISE EXCEPTION 'Produto sem preço válido na tabela do cliente' USING ERRCODE='P4D04';
      END IF;
      v_preco := round(v_preco,2);
      v_subtotal := round(v_preco*v_qty,2);
      v_total_itens := v_total_itens+v_subtotal;
      v_requested := v_requested+v_qty;
      v_items := v_items || jsonb_build_array(jsonb_build_object(
        'produto_id',v_product.id,'quantidade',v_qty,'preco_unitario',v_preco,'subtotal',v_subtotal,
        'cor_item',left(v_item->>'cor_item',100),'marca_item',left(v_item->>'marca_item',100),
        'avarias',left(v_item->>'avarias',1000),'posicao_prateleira',left(v_item->>'posicao_prateleira',100),
        'observacoes',left(v_item->>'observacoes',1000)
      ));
    END LOOP;
    IF _desconto>v_total_itens THEN
      RAISE EXCEPTION 'O desconto supera o total da venda' USING ERRCODE='P4D04';
    END IF;
    v_total := round((v_total_itens-_desconto)*(1+_percentual/100),2);
    IF v_total NOT BETWEEN 0.01 AND 99999999.99 OR v_total_itens>99999999.99 THEN
      RAISE EXCEPTION 'Total do ROL fora dos limites permitidos' USING ERRCODE='P4D04';
    END IF;

    SELECT limite_carga INTO v_limit FROM public.pdv_capacidades_diarias
    WHERE tenant_id=_tenant AND area='residencial' AND data=_entrega AND ativo;
    IF NOT FOUND THEN
      SELECT limite_carga INTO v_limit FROM public.pdv_capacidade_configuracoes
      WHERE tenant_id=_tenant AND area='residencial' AND ativo;
    END IF;
    IF v_limit IS NOT NULL THEN
      SELECT coalesce(sum(i.quantidade),0) INTO v_reserved FROM public.ordens_servico o
      JOIN public.clientes c ON c.id=o.cliente_id AND c.tenant_id=o.tenant_id
      JOIN public.itens_ordem_servico i ON i.ordem_servico_id=o.id AND i.tenant_id=o.tenant_id
      WHERE o.tenant_id=_tenant AND c.classificacao IN ('domestico','residencial')
        AND o.data_previsao_entrega=_entrega AND o.status NOT IN ('cancelada','cancelado');
      IF v_reserved+v_requested>v_limit THEN
        RAISE EXCEPTION 'A data escolhida não possui capacidade disponível para este pedido' USING ERRCODE='P4D04';
      END IF;
    END IF;

    -- The origin number generator uses MAX; serialize this entry point across
    -- delivery days. A competing legacy writer can still hit the unique index.
    PERFORM pg_advisory_xact_lock(hashtextextended('rol-numero:' || _tenant::text,0));
    BEGIN
      INSERT INTO public.ordens_servico (
        numero,tenant_id,cliente_id,atendente_id,data_retirada,data_previsao_entrega,status,prioridade,
        observacoes,valor_total,valor_desconto,status_pagamento,valor_pago,pago_na_entrada,
        urgente,percentual_urgencia,origem,operation_type,pdv_idempotency_key,pdv_request_hash,
        condicao_pagamento,condicoes_comerciais,tabela_preco_tipo_snapshot,capacidade_reservada,
        capacidade_limite_snapshot,capacidade_excecao,recebimento_modalidade,entrega_modalidade,taxa_entrega
      ) VALUES (
        '',_tenant,_cliente,v_atendente,v_intake,_entrega,'retirada',CASE WHEN _urgente THEN 'urgente' ELSE 'normal' END,
        _observacoes,v_total,_desconto,'pendente',0,false,_urgente,_percentual,'residencial','domestico',_chave,v_hash,
        'retirada',coalesce(v_config,'{}'::jsonb) || jsonb_build_object('tabela_preco_tipo',v_tabela),
        v_tabela,v_requested,v_limit,false,'balcao','balcao',0
      )
      RETURNING id,numero,valor_total,status_pagamento,data_previsao_entrega,data_retirada,capacidade_reservada,
        capacidade_limite_snapshot,pdv_request_hash,cliente_id,origem,operation_type INTO v_order;
    EXCEPTION WHEN unique_violation THEN
      GET STACKED DIAGNOSTICS v_collision=CONSTRAINT_NAME;
      IF v_collision='uq_ordens_servico_pdv_idempotency_key' THEN
        RAISE EXCEPTION 'Chave já utilizada em outro atendimento' USING ERRCODE='P4D02';
      ELSIF v_collision='uq_ordens_servico_tenant_numero' THEN
        RAISE EXCEPTION 'Numeração ocupada por outro atendimento' USING ERRCODE='40001';
      END IF;
      RAISE;
    END;
    IF nullif(v_order.numero,'') IS NULL THEN
      RAISE EXCEPTION 'Numeração do ROL indisponível' USING ERRCODE='P4D05';
    END IF;
    INSERT INTO public.itens_ordem_servico (
      tenant_id,ordem_servico_id,produto_id,quantidade,preco_unitario,subtotal,
      cor_item,marca_item,avarias,posicao_prateleira,observacoes,operation_type
    )
    SELECT _tenant,v_order.id,i.produto_id,i.quantidade,i.preco_unitario,i.subtotal,
      i.cor_item,i.marca_item,i.avarias,i.posicao_prateleira,i.observacoes,'domestico'
    FROM jsonb_to_recordset(v_items) AS i(produto_id uuid,quantidade numeric,preco_unitario numeric,
      subtotal numeric,cor_item text,marca_item text,avarias text,posicao_prateleira text,observacoes text);

    -- Older restored schemas only record status changes on UPDATE.
    INSERT INTO public.historico_producao (
      tenant_id,ordem_servico_id,etapa_nova,funcionario_id,observacoes,dados_formulario
    )
    SELECT _tenant,v_order.id,'retirada',v_atendente,'OS criada',
      jsonb_build_object('origem','residencial','data_retirada',v_intake)
    WHERE NOT EXISTS (SELECT FROM public.historico_producao h
      WHERE h.tenant_id=_tenant AND h.ordem_servico_id=v_order.id
        AND h.etapa_anterior IS NULL AND h.etapa_nova='retirada');

    -- Refuse to commit an unaudited order, even if a trigger was disabled after installation.
    IF NOT EXISTS (SELECT FROM public.audit_events a WHERE a.tenant_id=_tenant AND a.actor_id=v_actor
      AND a.occurred_at>=transaction_timestamp() AND a.action='INSERT'
      AND a.entity_table='ordens_servico' AND a.entity_id::text=v_order.id::text)
      OR (SELECT count(*) FROM public.itens_ordem_servico i WHERE i.tenant_id=_tenant
        AND i.ordem_servico_id=v_order.id AND EXISTS (
          SELECT FROM public.audit_events a WHERE a.tenant_id=_tenant AND a.actor_id=v_actor
            AND a.occurred_at>=transaction_timestamp() AND a.action='INSERT'
            AND a.entity_table='itens_ordem_servico' AND a.entity_id::text=i.id::text
        )) <> jsonb_array_length(v_items) THEN
      RAISE EXCEPTION 'Auditoria do ROL indisponível' USING ERRCODE='P4D05';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'order',jsonb_build_object('id',v_order.id,'number',v_order.numero,'total',v_order.valor_total,
      'paymentStatus',v_order.status_pagamento,'deliveryDate',v_order.data_previsao_entrega),
    'payment',NULL,'idempotent',v_replay,
    'intake',jsonb_build_object('date',v_order.data_retirada,'receiptMode','balcao','deliveryMode','balcao',
      'addressSnapshot','{}'::jsonb,'deliveryFee',0,'distanceKm',NULL),
    'capacity',jsonb_build_object('configured',v_order.capacidade_limite_snapshot IS NOT NULL,
      'limit',v_order.capacidade_limite_snapshot,'reserved',v_reserved,'requested',v_order.capacidade_reservada,'override',false)
  );
END
$function$;

ALTER FUNCTION private.criar_rol_domestico(uuid,uuid,date,date,boolean,numeric,numeric,text,jsonb,text)
  OWNER TO anjolav_domestic_rol_owner;
REVOKE ALL ON FUNCTION private.criar_rol_domestico(uuid,uuid,date,date,boolean,numeric,numeric,text,jsonb,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.criar_rol_domestico(uuid,uuid,date,date,boolean,numeric,numeric,text,jsonb,text)
  TO anjolav_api;
COMMIT;
