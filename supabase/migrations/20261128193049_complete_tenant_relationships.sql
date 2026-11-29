-- Cross-company references must be rejected by the database, even when a
-- caller bypasses the application. All existing rows are validated below.
ALTER TABLE public.folha_beneficios
  ADD CONSTRAINT folha_beneficios_beneficio_id_tenant_fk
  FOREIGN KEY (beneficio_id, tenant_id) REFERENCES public.beneficios_catalogo(id, tenant_id) NOT VALID;
ALTER TABLE public.folha_beneficios VALIDATE CONSTRAINT folha_beneficios_beneficio_id_tenant_fk;

CREATE INDEX IF NOT EXISTS folha_beneficios_beneficio_id_tenant_idx
  ON public.folha_beneficios (beneficio_id, tenant_id) WHERE beneficio_id IS NOT NULL;

ALTER TABLE public.folha_beneficios
  ADD CONSTRAINT folha_beneficios_funcionario_id_tenant_fk
  FOREIGN KEY (funcionario_id, tenant_id) REFERENCES public.funcionarios(id, tenant_id) NOT VALID;
ALTER TABLE public.folha_beneficios VALIDATE CONSTRAINT folha_beneficios_funcionario_id_tenant_fk;

CREATE INDEX IF NOT EXISTS folha_beneficios_funcionario_id_tenant_idx
  ON public.folha_beneficios (funcionario_id, tenant_id) WHERE funcionario_id IS NOT NULL;

ALTER TABLE public.folha_pagamento
  ADD CONSTRAINT folha_pagamento_conta_pagar_id_tenant_fk
  FOREIGN KEY (conta_pagar_id, tenant_id) REFERENCES public.contas_pagar(id, tenant_id) NOT VALID;
ALTER TABLE public.folha_pagamento VALIDATE CONSTRAINT folha_pagamento_conta_pagar_id_tenant_fk;

CREATE INDEX IF NOT EXISTS folha_pagamento_conta_pagar_id_tenant_idx
  ON public.folha_pagamento (conta_pagar_id, tenant_id) WHERE conta_pagar_id IS NOT NULL;

ALTER TABLE public.mensagens_log
  ADD CONSTRAINT mensagens_log_fatura_id_tenant_fk
  FOREIGN KEY (fatura_id, tenant_id) REFERENCES public.faturas(id, tenant_id) NOT VALID;
ALTER TABLE public.mensagens_log VALIDATE CONSTRAINT mensagens_log_fatura_id_tenant_fk;

CREATE INDEX IF NOT EXISTS mensagens_log_fatura_id_tenant_idx
  ON public.mensagens_log (fatura_id, tenant_id) WHERE fatura_id IS NOT NULL;

ALTER TABLE public.mensagens_log
  ADD CONSTRAINT mensagens_log_manual_parent_id_tenant_fk
  FOREIGN KEY (manual_parent_id, tenant_id) REFERENCES public.mensagens_log(id, tenant_id) NOT VALID;
ALTER TABLE public.mensagens_log VALIDATE CONSTRAINT mensagens_log_manual_parent_id_tenant_fk;

CREATE INDEX IF NOT EXISTS mensagens_log_manual_parent_id_tenant_idx
  ON public.mensagens_log (manual_parent_id, tenant_id) WHERE manual_parent_id IS NOT NULL;

ALTER TABLE public.movimentacoes_estoque
  ADD CONSTRAINT movimentacoes_estoque_local_destino_id_tenant_fk
  FOREIGN KEY (local_destino_id, tenant_id) REFERENCES public.estoque_locais(id, tenant_id) NOT VALID;
ALTER TABLE public.movimentacoes_estoque VALIDATE CONSTRAINT movimentacoes_estoque_local_destino_id_tenant_fk;

CREATE INDEX IF NOT EXISTS movimentacoes_estoque_local_destino_id_tenant_idx
  ON public.movimentacoes_estoque (local_destino_id, tenant_id) WHERE local_destino_id IS NOT NULL;

ALTER TABLE public.movimentacoes_estoque
  ADD CONSTRAINT movimentacoes_estoque_local_origem_id_tenant_fk
  FOREIGN KEY (local_origem_id, tenant_id) REFERENCES public.estoque_locais(id, tenant_id) NOT VALID;
ALTER TABLE public.movimentacoes_estoque VALIDATE CONSTRAINT movimentacoes_estoque_local_origem_id_tenant_fk;

CREATE INDEX IF NOT EXISTS movimentacoes_estoque_local_origem_id_tenant_idx
  ON public.movimentacoes_estoque (local_origem_id, tenant_id) WHERE local_origem_id IS NOT NULL;

ALTER TABLE public.ordens_servico
  ADD CONSTRAINT ordens_servico_agendamento_id_tenant_fk
  FOREIGN KEY (agendamento_id, tenant_id) REFERENCES public.agendamentos(id, tenant_id) NOT VALID;
ALTER TABLE public.ordens_servico VALIDATE CONSTRAINT ordens_servico_agendamento_id_tenant_fk;

-- Self-references inside one reviewed entity are removed by the same DELETE.
-- References from another company remain blockers.
-- Inventory order is child-first. External references (including CASCADE and
-- SET NULL) must never cause a write to a row outside the reviewed tenant/set.
CREATE OR REPLACE FUNCTION private.esvaziar_entidades(
  _empresa_id uuid, _entidades text[], _revisao text, _confirmacao text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  inventario constant text[] := ARRAY[
    'itens_lancamento',
    'lancamentos_fatura',
    'historico_envios',
    'folha_beneficios',
    'itens_lancamento_cliente',
    'itens_contrato_aluguel',
    'caixa_movimentacoes',
    'pdv_pagamentos',
    'paradas_rota',
    'historico_producao',
    'fidelidade_lancamentos',
    'lotes_ordens',
    'mensagens_log_eventos',
    'mensagens_log',
    'notificacoes_enviadas',
    'movimentacoes_estoque',
    'asaas_webhook_events',
    'lancamentos',
    'lancamentos_cliente',
    'itens_ordem_servico',
    'faturas',
    'orcamentos',
    'ordens_servico',
    'agendamentos',
    'eventos_agenda',
    'rotas_entrega',
    'lotes_producao',
    'caixas',
    'folha_pagamento',
    'contas_pagar',
    'contratos_aluguel',
    'configuracoes_pagamento_cliente',
    'configuracoes_cliente',
    'enderecos_clientes',
    'precos_especiais',
    'asaas_charges',
    'estoque_produtos',
    'motoristas',
    'veiculos',
    'produtos',
    'fornecedores',
    'clientes'
  ];
  empresa uuid := private.current_tenant_id();
  executar boolean := _revisao IS NOT NULL;
  tabelas text[];
  tabela text;
  vinculo record;
  filtro text;
  existe boolean;
  quantidade bigint;
  assinatura text;
  assinaturas jsonb := '{}'::jsonb;
  contagens jsonb := '{}'::jsonb;
  impedimentos jsonb := '[]'::jsonb;
  revisao text;
  total bigint := 0;
BEGIN
  IF auth.uid() IS NULL OR empresa IS NULL OR _empresa_id IS DISTINCT FROM empresa
    OR NOT coalesce(private.is_tenant_admin(empresa), false)
    OR NOT coalesce(private.can_access_area('central'), false)
    OR NOT coalesce(private.has_any_module_access(ARRAY['configuracoes']), false) THEN
    RAISE EXCEPTION 'Acesse a empresa ativa com uma sessão administrativa validada.' USING ERRCODE='42501';
  END IF;
  PERFORM set_config('anjolav.exclusao_entidades_empresa','',true);
  IF coalesce(cardinality(_entidades),0) NOT BETWEEN 1 AND cardinality(inventario)
    OR array_ndims(_entidades) <> 1 OR array_position(_entidades,NULL::text) IS NOT NULL
    OR NOT (_entidades <@ inventario) THEN
    RAISE EXCEPTION 'Seleção de entidades inválida.' USING ERRCODE='22023';
  END IF;
  -- Both optional dependencies require a non-null reference to their parent.
  -- Never let the payments disappear while their service orders survive.
  IF 'pdv_pagamentos'=ANY(_entidades) AND NOT 'ordens_servico'=ANY(_entidades) THEN
    RAISE EXCEPTION 'Inclua os ROLs para esvaziar os respectivos pagamentos do PDV.' USING ERRCODE='22023';
  END IF;
  IF 'fidelidade_lancamentos'=ANY(_entidades) AND NOT 'ordens_servico'=ANY(_entidades) THEN
    RAISE EXCEPTION 'Inclua os ROLs para revisar os lançamentos de fidelidade.' USING ERRCODE='22023';
  END IF;
  IF 'mensagens_log_eventos'=ANY(_entidades) AND NOT 'mensagens_log'=ANY(_entidades) THEN
    RAISE EXCEPTION 'Inclua o log de mensagens para esvaziar seus eventos.' USING ERRCODE='22023';
  END IF;
  IF (executar AND _confirmacao IS DISTINCT FROM 'EXCLUIR') OR (NOT executar AND _confirmacao IS NOT NULL) THEN
    RAISE EXCEPTION 'Revise a seleção antes de confirmar a exclusão.' USING ERRCODE='22023';
  END IF;

  SELECT array_agg(t ORDER BY pos) INTO tabelas
    FROM unnest(inventario) WITH ORDINALITY AS i(t,pos) WHERE t = ANY(_entidades);

  IF executar THEN
    -- Prevent inserts between the fingerprint and DELETE. All requests lock in
    -- the same order and fail immediately if normal business writes are active.
    FOR tabela IN
      SELECT DISTINCT t FROM unnest(tabelas
        || CASE WHEN 'agendamentos'=ANY(tabelas) THEN ARRAY['ordens_servico'] ELSE '{}'::text[] END
        || CASE WHEN 'faturas'=ANY(tabelas) THEN ARRAY['mensagens_log'] ELSE '{}'::text[] END
        || CASE WHEN 'ordens_servico'=ANY(tabelas) AND to_regclass('public.producao_operacoes') IS NOT NULL THEN ARRAY['producao_operacoes'] ELSE '{}'::text[] END
        || CASE WHEN 'ordens_servico'=ANY(tabelas) THEN ARRAY['lancamentos'] ELSE '{}'::text[] END) AS l(t)
      ORDER BY t
    LOOP
      EXECUTE format('LOCK TABLE public.%I IN EXCLUSIVE MODE NOWAIT', tabela);
    END LOOP;
  END IF;

  -- Never erase unrelated loyalty entries or entries from another company.
  IF 'fidelidade_lancamentos'=ANY(tabelas) AND EXISTS (
    SELECT FROM public.fidelidade_lancamentos f
    LEFT JOIN public.ordens_servico o ON o.id=f.ordem_servico_id AND o.tenant_id=empresa
    WHERE f.tenant_id=empresa AND o.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Há lançamentos de fidelidade sem vínculo com os ROLs selecionados.' USING ERRCODE='55000';
  END IF;

  -- The historical events FK does not include tenant_id.
  IF 'mensagens_log_eventos'=ANY(tabelas) AND EXISTS (
    SELECT FROM public.mensagens_log_eventos e JOIN public.mensagens_log m ON m.id=e.mensagem_id
    WHERE e.tenant_id=empresa AND m.tenant_id IS DISTINCT FROM empresa
  ) THEN
    RAISE EXCEPTION 'Um evento possui vínculo incompatível com a empresa ativa.' USING ERRCODE='55000';
  END IF;

  FOREACH tabela IN ARRAY tabelas LOOP
    EXECUTE format('SELECT count(*), md5(coalesce(string_agg(id::text || xmin::text, '','' ORDER BY id), '''')) FROM public.%I WHERE tenant_id=$1', tabela)
      INTO quantidade, assinatura USING empresa;
    contagens := contagens || jsonb_build_object(tabela, quantidade);
    assinaturas := assinaturas || jsonb_build_object(tabela, assinatura);
    total := total + quantidade;
  END LOOP;
  revisao := md5(empresa::text || auth.uid()::text || assinaturas::text);
  IF executar AND revisao IS DISTINCT FROM _revisao THEN
    RAISE EXCEPTION 'Os registros mudaram desde a revisão. Abra uma nova revisão.' USING ERRCODE='40001';
  END IF;

  -- Resolve the actual FK column pairs including composite keys. A selected
  -- child is safe only when it belongs to this tenant and is deleted first.
  FOR vinculo IN
    SELECT pn.nspname AS ps, p.relname::text AS pai, cn.nspname AS cs, c.relname::text AS filha,
      (SELECT string_agg(format('c.%I = p.%I', ca.attname, pa.attname), ' AND ' ORDER BY k.pos)
       FROM unnest(fk.conkey, fk.confkey) WITH ORDINALITY k(cc,pc,pos)
       JOIN pg_attribute ca ON ca.attrelid=c.oid AND ca.attnum=k.cc
       JOIN pg_attribute pa ON pa.attrelid=p.oid AND pa.attnum=k.pc) AS condicao
    FROM pg_constraint fk JOIN pg_class c ON c.oid=fk.conrelid
    JOIN pg_namespace cn ON cn.oid=c.relnamespace
    JOIN pg_class p ON p.oid=fk.confrelid JOIN pg_namespace pn ON pn.oid=p.relnamespace
    WHERE fk.contype='f' AND pn.nspname='public' AND p.relname::text=ANY(tabelas)
    UNION ALL
    SELECT 'public', l.pai, 'public', l.filha, l.condicao FROM (VALUES
      ('agendamentos','ordens_servico','c.agendamento_id = p.id'),
      ('faturas','mensagens_log','c.fatura_id = p.id'),
      ('ordens_servico','lancamentos','c.tenant_id = p.tenant_id AND c.ordem_servico_id IS NULL AND c.cliente_id = p.cliente_id AND c.numero_rol = p.numero')
    ) l(pai,filha,condicao) WHERE l.pai=ANY(tabelas)
  LOOP
    CONTINUE WHEN (contagens->>vinculo.pai)::bigint = 0;
    filtro := '';
    IF vinculo.cs='public' AND (
      array_position(tabelas,vinculo.filha) < array_position(tabelas,vinculo.pai)
      OR (vinculo.filha=vinculo.pai AND vinculo.filha=ANY(tabelas))
    ) THEN
      filtro := ' AND c.tenant_id IS DISTINCT FROM $1';
    END IF;
    EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I c JOIN %I.%I p ON %s WHERE p.tenant_id=$1%s)',
      vinculo.cs,vinculo.filha,vinculo.ps,vinculo.pai,vinculo.condicao,filtro)
      INTO existe USING empresa;
    IF existe THEN
      impedimentos := impedimentos || jsonb_build_array(jsonb_build_object('entidade',vinculo.pai,'vinculo',vinculo.filha));
    END IF;
  END LOOP;

  IF 'ordens_servico'=ANY(tabelas) AND to_regclass('public.producao_operacoes') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT FROM public.producao_operacoes op JOIN public.ordens_servico o ON op.ordens_servico_ids @> ARRAY[o.id] WHERE o.tenant_id=$1)'
      INTO existe USING empresa;
    IF existe THEN
      impedimentos := impedimentos || '[{"entidade":"ordens_servico","vinculo":"producao_operacoes"}]'::jsonb;
    END IF;
  END IF;
  IF executar THEN
    IF jsonb_array_length(impedimentos)>0 THEN
      RAISE EXCEPTION 'Existem registros vinculados fora da seleção. Revise as entidades.' USING ERRCODE='55000';
    END IF;
    IF ARRAY['itens_lancamento','lancamentos','ordens_servico'] <@ tabelas THEN
      PERFORM set_config('anjolav.exclusao_entidades_empresa',empresa::text,true);
    END IF;
    FOREACH tabela IN ARRAY tabelas LOOP
      EXECUTE format('DELETE FROM public.%I WHERE tenant_id=$1', tabela) USING empresa;
      GET DIAGNOSTICS quantidade = ROW_COUNT;
      IF quantidade <> (contagens->>tabela)::bigint THEN
        RAISE EXCEPTION 'As quantidades mudaram. Revise as entidades.' USING ERRCODE='40001';
      END IF;
      IF quantidade > 0 THEN
        INSERT INTO public.audit_events (tenant_id,actor_id,action,entity_schema,entity_table,old_data)
        VALUES (empresa,auth.uid(),'DELETE','public',tabela,
          jsonb_build_object('origem','manutencao_entidades','quantidade',quantidade,'revisao',revisao));
      END IF;
    END LOOP;
    PERFORM set_config('anjolav.exclusao_entidades_empresa','',true);
  END IF;
  RETURN jsonb_build_object('revisao',revisao,'contagens',contagens,'total',total,'impedimentos',impedimentos);
EXCEPTION WHEN lock_not_available THEN
  RAISE EXCEPTION 'Há uma operação em andamento. Aguarde e revise a seleção novamente.' USING ERRCODE='55P03';
END;
$$;
