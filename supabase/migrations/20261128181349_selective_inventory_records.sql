-- Maintenance is limited to the active company and to the module that owns
-- each record. Native deletes still execute under the caller's RLS policies.
CREATE FUNCTION public.entidades_exclusao_seletiva(_empresa_id uuid)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR _empresa_id IS NULL OR _empresa_id IS DISTINCT FROM private.current_tenant_id()
    OR NOT coalesce(private.is_tenant_admin(_empresa_id),false)
    OR NOT coalesce(private.can_access_area('central'),false)
    OR NOT coalesce(private.has_any_module_access(ARRAY['configuracoes']),false) THEN
    RAISE EXCEPTION 'A exclusão exige acesso administrativo à empresa ativa.' USING ERRCODE='42501';
  END IF;
  RETURN ARRAY(
    SELECT entidade FROM (VALUES
      ('clientes','clientes'),
      ('ordens_servico','ordens'),
      ('orcamentos','ordens'),
      ('agendamentos','agenda'),
      ('produtos','produtos'),
      ('fornecedores','produtos'),
      ('eventos_agenda','agenda'),
      ('enderecos_clientes','clientes'),
      ('configuracoes_cliente','clientes'),
      ('configuracoes_pagamento_cliente','clientes'),
      ('precos_especiais','clientes'),
      ('motoristas','agenda'),
      ('veiculos','agenda'),
      ('itens_ordem_servico','ordens'),
      ('itens_lancamento','faturamento'),
      ('itens_lancamento_cliente','faturamento'),
      ('lancamentos_fatura','faturamento'),
      ('lotes_ordens','producao'),
      ('lotes_producao','producao')
    ) a(entidade,modulo)
    WHERE private.has_any_module_access(ARRAY[modulo])
      AND (entidade IN ('clientes','ordens_servico','orcamentos','agendamentos','enderecos_clientes')
        OR (has_table_privilege('authenticated',format('public.%I',entidade),'DELETE')
          AND EXISTS (SELECT FROM pg_policy pol
            WHERE pol.polrelid=to_regclass(format('public.%I',entidade))
              AND pol.polpermissive AND pol.polcmd IN ('d','*')
              AND (0=ANY(pol.polroles) OR EXISTS (SELECT FROM unnest(pol.polroles) r
                WHERE pg_has_role('authenticated',nullif(r,0),'USAGE'))))))
    ORDER BY entidade);
END;
$$;

CREATE FUNCTION public.listar_registros_manutencao(
  _empresa_id uuid, _tipo text, _termo text, _de date, _ate date, _pagina integer)
RETURNS TABLE(id uuid, titulo text, detalhe text, dia date)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF _tipo IS NULL OR NOT (_tipo=ANY(public.entidades_exclusao_seletiva(_empresa_id))) THEN
    RAISE EXCEPTION 'Entidade indisponível para esta sessão.' USING ERRCODE='42501';
  END IF;
  IF _pagina IS NULL OR _pagina<0 OR length(_termo)>100 OR _de>_ate THEN
    RAISE EXCEPTION 'Filtros inválidos.' USING ERRCODE='22023';
  END IF;
  RETURN QUERY
  SELECT r.id, coalesce(nullif(r.titulo,''),left(r.id::text,8)),r.detalhe,r.dia FROM (
    SELECT t.id, t.nome AS titulo, concat_ws(' · ', t.codigo, t.categoria, 'R$ ' || replace(t.preco::numeric(14,2)::text,'.',','), t.status) AS detalhe,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.produtos t
    WHERE _tipo='produtos' AND t.tenant_id=_empresa_id
    UNION ALL
    SELECT t.id, t.nome AS titulo, concat_ws(' · ', t.razao_social, t.categoria, case when t.ativo then 'Ativo' else 'Inativo' end) AS detalhe,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.fornecedores t
    WHERE _tipo='fornecedores' AND t.tenant_id=_empresa_id
    UNION ALL
    SELECT t.id, t.titulo AS titulo, concat_ws(' · ', t.tipo, to_char(t.horario,'HH24:MI'), case when t.concluido then 'Concluído' else 'Em aberto' end) AS detalhe,
           t.data_evento::date AS dia
    FROM public.eventos_agenda t
    WHERE _tipo='eventos_agenda' AND t.tenant_id=_empresa_id
    UNION ALL
    SELECT t.id, concat_ws(', ', t.logradouro,t.numero) AS titulo, concat_ws(' · ', c.razao_social, t.bairro, t.cidade, t.uf) AS detalhe,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.enderecos_clientes t
    LEFT JOIN public.clientes c ON c.id=t.cliente_id AND c.tenant_id=t.tenant_id
    WHERE _tipo='enderecos_clientes' AND t.tenant_id=_empresa_id
    UNION ALL
    SELECT t.id, c.razao_social AS titulo, concat_ws(' · ', t.frequencia, t.tipo_relatorio) AS detalhe,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.configuracoes_cliente t
    LEFT JOIN public.clientes c ON c.id=t.cliente_id AND c.tenant_id=t.tenant_id
    WHERE _tipo='configuracoes_cliente' AND t.tenant_id=_empresa_id
    UNION ALL
    SELECT t.id, c.razao_social AS titulo, concat_ws(' · ', t.condicao_pagamento,t.tipo_faturamento,t.forma_pagamento) AS detalhe,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.configuracoes_pagamento_cliente t
    LEFT JOIN public.clientes c ON c.id=t.cliente_id AND c.tenant_id=t.tenant_id
    WHERE _tipo='configuracoes_pagamento_cliente' AND t.tenant_id=_empresa_id
    UNION ALL
    SELECT t.id, p.nome AS titulo, concat_ws(' · ', c.razao_social,'R$ ' || replace(t.preco_especial::numeric(14,2)::text,'.',',')) AS detalhe,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.precos_especiais t
    LEFT JOIN public.clientes c ON c.id=t.cliente_id AND c.tenant_id=t.tenant_id
    LEFT JOIN public.produtos p ON p.id=t.produto_id AND p.tenant_id=t.tenant_id
    WHERE _tipo='precos_especiais' AND t.tenant_id=_empresa_id
    UNION ALL
    SELECT t.id, t.nome AS titulo, case when t.ativo then 'Ativo' else 'Inativo' end AS detalhe,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.motoristas t
    WHERE _tipo='motoristas' AND t.tenant_id=_empresa_id
    UNION ALL
    SELECT t.id, t.placa AS titulo, concat_ws(' · ', t.modelo, t.ano, t.cor) AS detalhe,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.veiculos t
    WHERE _tipo='veiculos' AND t.tenant_id=_empresa_id
    UNION ALL
    SELECT t.id, p.nome AS titulo, concat_ws(' · ', 'ROL ' || o.numero, t.quantidade || ' un.', o.status) AS detalhe,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.itens_ordem_servico t
    LEFT JOIN public.produtos p ON p.id=t.produto_id AND p.tenant_id=t.tenant_id
    LEFT JOIN public.ordens_servico o ON o.id=t.ordem_servico_id AND o.tenant_id=t.tenant_id
    WHERE _tipo='itens_ordem_servico' AND t.tenant_id=_empresa_id
    UNION ALL
    SELECT t.id, t.produto_nome AS titulo, concat_ws(' · ', 'ROL ' || l.numero_rol, t.quantidade || ' ' || t.unidade) AS detalhe,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.itens_lancamento t
    LEFT JOIN public.lancamentos l ON l.id=t.lancamento_id AND l.tenant_id=t.tenant_id
    WHERE _tipo='itens_lancamento' AND t.tenant_id=_empresa_id
    UNION ALL
    SELECT t.id, p.nome AS titulo, concat_ws(' · ', c.razao_social, t.quantidade || ' un.', pl.status) AS detalhe,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.itens_lancamento_cliente t
    LEFT JOIN public.produtos p ON p.id=t.produto_id AND p.tenant_id=t.tenant_id
    LEFT JOIN public.lancamentos_cliente pl ON pl.id=t.lancamento_id AND pl.tenant_id=t.tenant_id
    LEFT JOIN public.clientes c ON c.id=pl.cliente_id AND c.tenant_id=t.tenant_id
    WHERE _tipo='itens_lancamento_cliente' AND t.tenant_id=_empresa_id
    UNION ALL
    SELECT t.id, 'ROL ' || l.numero_rol AS titulo, concat_ws(' · ', 'Fatura ' || coalesce(f.numero_nf, left(f.id::text,8)), c.razao_social, f.status) AS detalhe,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.lancamentos_fatura t
    LEFT JOIN public.lancamentos l ON l.id=t.lancamento_id AND l.tenant_id=t.tenant_id
    LEFT JOIN public.faturas f ON f.id=t.fatura_id AND f.tenant_id=t.tenant_id
    LEFT JOIN public.clientes c ON c.id=f.cliente_id AND c.tenant_id=t.tenant_id
    WHERE _tipo='lancamentos_fatura' AND t.tenant_id=_empresa_id
    UNION ALL
    SELECT t.id, 'ROL ' || o.numero AS titulo, concat_ws(' · ', 'Lote ' || b.numero_lote,b.etapa_atual,b.status) AS detalhe,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.lotes_ordens t
    LEFT JOIN public.ordens_servico o ON o.id=t.ordem_servico_id AND o.tenant_id=t.tenant_id
    LEFT JOIN public.lotes_producao b ON b.id=t.lote_id AND b.tenant_id=t.tenant_id
    WHERE _tipo='lotes_ordens' AND t.tenant_id=_empresa_id
    UNION ALL
    SELECT t.id, 'Lote ' || t.numero_lote AS titulo, concat_ws(' · ',t.etapa_atual,t.status) AS detalhe,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia
    FROM public.lotes_producao t
    WHERE _tipo='lotes_producao' AND t.tenant_id=_empresa_id
  ) r
  WHERE (_de IS NULL OR r.dia>=_de) AND (_ate IS NULL OR r.dia<=_ate)
    AND (coalesce(_termo,'')='' OR strpos(lower(concat_ws(' ',r.titulo,r.detalhe,r.id)),lower(_termo))>0)
  ORDER BY r.dia DESC NULLS LAST, r.id LIMIT 51 OFFSET _pagina::bigint*50;
END;
$$;

-- Check incoming foreign keys, including SET NULL and CASCADE, across RLS.
-- The caller locks the exact parent rows before this check.
CREATE FUNCTION private.verificar_vinculos_selecao(_empresa_id uuid,_tipo text,_ids uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  fk record;
  encontrado boolean;
BEGIN
  IF _tipo IS NULL OR NOT (_tipo=ANY(public.entidades_exclusao_seletiva(_empresa_id)))
    OR coalesce(cardinality(_ids),0) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Seleção inválida.' USING ERRCODE='42501';
  END IF;
  -- A child can have no incoming FK and still belong to a posted document.
  -- Lock its parent so posting and selective deletion cannot pass each other.
  IF _tipo='lancamentos_fatura' THEN
    FOR fk IN SELECT f.status FROM public.lancamentos_fatura i JOIN public.faturas f ON f.id=i.fatura_id
      WHERE i.tenant_id=_empresa_id AND i.id=ANY(_ids) ORDER BY f.id FOR SHARE OF f NOWAIT LOOP
      IF fk.status IS DISTINCT FROM 'cancelado' THEN
        RAISE EXCEPTION 'Este lançamento integra uma fatura vigente. Revise a fatura em Faturamento.' USING ERRCODE='55000';
      END IF;
    END LOOP;
  ELSIF _tipo='itens_ordem_servico' THEN
    FOR fk IN SELECT o.status,o.valor_pago,o.status_pagamento FROM public.itens_ordem_servico i
      JOIN public.ordens_servico o ON o.id=i.ordem_servico_id WHERE i.tenant_id=_empresa_id AND i.id=ANY(_ids)
      ORDER BY o.id FOR SHARE OF o NOWAIT LOOP
      IF fk.status IS DISTINCT FROM 'cancelada' OR coalesce(fk.valor_pago,0)<>0 OR fk.status_pagamento IS DISTINCT FROM 'pendente' THEN
        RAISE EXCEPTION 'Edite as peças pelo ROL para recalcular o pedido e preservar os pagamentos.' USING ERRCODE='55000';
      END IF;
    END LOOP;
  ELSIF _tipo='itens_lancamento' THEN
    FOR fk IN SELECT l.status,l.fatura_id,l.ordem_servico_id,i.subtotal FROM public.itens_lancamento i
      JOIN public.lancamentos l ON l.id=i.lancamento_id WHERE i.tenant_id=_empresa_id AND i.id=ANY(_ids)
      ORDER BY l.id FOR SHARE OF l NOWAIT LOOP
      IF fk.fatura_id IS NOT NULL OR fk.ordem_servico_id IS NOT NULL OR (coalesce(fk.subtotal,0)<>0 AND fk.status IS DISTINCT FROM 'cancelado') THEN
        RAISE EXCEPTION 'Edite o item no lançamento de origem para preservar o valor do documento.' USING ERRCODE='55000';
      END IF;
    END LOOP;
  ELSIF _tipo='itens_lancamento_cliente' THEN
    FOR fk IN SELECT l.status,l.ordem_servico_id FROM public.itens_lancamento_cliente i
      JOIN public.lancamentos_cliente l ON l.id=i.lancamento_id WHERE i.tenant_id=_empresa_id AND i.id=ANY(_ids)
      ORDER BY l.id FOR SHARE OF l NOWAIT LOOP
      IF fk.status IS DISTINCT FROM 'pendente' OR fk.ordem_servico_id IS NOT NULL THEN
        RAISE EXCEPTION 'O lançamento do cliente já foi conferido ou gerou um ROL.' USING ERRCODE='55000';
      END IF;
    END LOOP;
  END IF;
  FOR fk IN
    SELECT con.conrelid::regclass AS filha, c.relname, string_agg(
      format('c.%I=p.%I',ca.attname,pa.attname),' AND ' ORDER BY k.pos) AS pares
    FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid
    CROSS JOIN LATERAL unnest(con.conkey,con.confkey) WITH ORDINALITY k(cc,pc,pos)
    JOIN pg_attribute ca ON ca.attrelid=con.conrelid AND ca.attnum=k.cc
    JOIN pg_attribute pa ON pa.attrelid=con.confrelid AND pa.attnum=k.pc
    WHERE con.contype='f' AND con.confrelid=to_regclass(format('public.%I',_tipo))
    GROUP BY con.oid,con.conrelid,c.relname
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT FROM %s c JOIN public.%I p ON %s WHERE p.tenant_id=$1 AND p.id=ANY($2))',
      fk.filha,_tipo,fk.pares) INTO encontrado USING _empresa_id,_ids;
    IF encontrado THEN
      RAISE EXCEPTION 'A seleção possui registros vinculados (%). Desmarque o registro vinculado ou revise o vínculo.', fk.relname USING ERRCODE='23503';
    END IF;
  END LOOP;
END;
$$;

-- The client-address command also promotes a remaining active address.
CREATE FUNCTION private.excluir_enderecos_selecionados(_empresa_id uuid,_ids uuid[],_confirmacao text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  item record;
  total integer := 0;
  origem text := current_setting('anjolav.exclusao_seletiva',true);
BEGIN
  IF NOT ('enderecos_clientes'=ANY(public.entidades_exclusao_seletiva(_empresa_id)))
    OR _confirmacao IS DISTINCT FROM 'EXCLUIR' OR coalesce(cardinality(_ids),0) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Seleção de endereços inválida.' USING ERRCODE='42501';
  END IF;
  PERFORM set_config('anjolav.exclusao_seletiva','enderecos_clientes',true);
  FOR item IN SELECT a.id,a.cliente_id FROM public.enderecos_clientes a
    WHERE a.tenant_id=_empresa_id AND a.id=ANY(_ids) AND private.can_access_client(a.cliente_id)
    ORDER BY a.cliente_id,a.id FOR UPDATE NOWAIT
  LOOP
    PERFORM private.verificar_vinculos_selecao(_empresa_id,'enderecos_clientes',ARRAY[item.id]);
    PERFORM public.excluir_endereco_cliente(item.id,item.cliente_id);
    total := total+1;
  END LOOP;
  IF total<>cardinality(_ids) THEN RAISE EXCEPTION 'Atualize a seleção de endereços.' USING ERRCODE='P0002'; END IF;
  PERFORM set_config('anjolav.exclusao_seletiva',coalesce(origem,''),true);
  RETURN total;
END;
$$;

CREATE FUNCTION private.auditar_registro_selecionado()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  INSERT INTO public.audit_events(tenant_id,actor_id,action,entity_schema,entity_table,entity_id,old_data)
  VALUES(OLD.tenant_id,auth.uid(),'DELETE',TG_TABLE_SCHEMA,TG_TABLE_NAME,OLD.id::text,
    jsonb_build_object('origem','manutencao'));
  RETURN NULL;
END;
$$;

DO $$
DECLARE tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY[
    'produtos',
    'fornecedores',
    'eventos_agenda',
    'enderecos_clientes',
    'configuracoes_cliente',
    'configuracoes_pagamento_cliente',
    'precos_especiais',
    'motoristas',
    'veiculos',
    'itens_lancamento',
    'itens_lancamento_cliente',
    'lancamentos_fatura',
    'lotes_ordens',
    'lotes_producao'
  ] LOOP
    EXECUTE format('CREATE TRIGGER auditar_registro_selecionado AFTER DELETE ON public.%I FOR EACH ROW
      WHEN (current_setting(''anjolav.exclusao_seletiva'', true)=%L) EXECUTE FUNCTION private.auditar_registro_selecionado()',tabela,tabela);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.excluir_registros_manutencao(_empresa_id uuid,_tipo text,_ids uuid[],_confirmacao text)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  quantidade integer;
  bloqueados integer;
  origem text := current_setting('anjolav.exclusao_seletiva',true);
BEGIN
  IF _tipo IS NULL OR NOT (_tipo=ANY(public.entidades_exclusao_seletiva(_empresa_id))) THEN
    RAISE EXCEPTION 'Entidade indisponível para exclusão.' USING ERRCODE='42501';
  END IF;
  IF _confirmacao IS DISTINCT FROM 'EXCLUIR' OR coalesce(cardinality(_ids),0) NOT BETWEEN 1 AND 50
    OR array_ndims(_ids)<>1 OR (SELECT count(DISTINCT i) FROM unnest(_ids) i)<>cardinality(_ids) THEN
    RAISE EXCEPTION 'Selecione de 1 a 50 registros distintos e confirme digitando EXCLUIR.' USING ERRCODE='22023';
  END IF;
  IF _tipo IN ('clientes','ordens_servico','orcamentos','agendamentos') THEN
    RETURN private.excluir_registros_manutencao(_empresa_id,_tipo,_ids,_confirmacao);
  END IF;
  PERFORM set_config('anjolav.exclusao_seletiva',_tipo,true);
  IF _tipo='enderecos_clientes' THEN
    quantidade := private.excluir_enderecos_selecionados(_empresa_id,_ids,_confirmacao);
  ELSE
    EXECUTE format('SELECT count(*) FROM (SELECT id FROM public.%I WHERE tenant_id=$1 AND id=ANY($2)
      ORDER BY id FOR UPDATE NOWAIT) s',_tipo) INTO bloqueados USING _empresa_id,_ids;
    IF bloqueados<>cardinality(_ids) THEN
      RAISE EXCEPTION 'Um registro mudou ou está fora do seu acesso. Atualize a consulta.' USING ERRCODE='P0002';
    END IF;
    PERFORM private.verificar_vinculos_selecao(_empresa_id,_tipo,_ids);
    EXECUTE format('DELETE FROM public.%I WHERE tenant_id=$1 AND id=ANY($2)',_tipo) USING _empresa_id,_ids;
    GET DIAGNOSTICS quantidade=ROW_COUNT;
  END IF;
  IF quantidade<>cardinality(_ids) THEN RAISE EXCEPTION 'A seleção mudou ou possui restrições. Revise os registros.' USING ERRCODE='40001'; END IF;
  PERFORM set_config('anjolav.exclusao_seletiva',coalesce(origem,''),true);
  RETURN quantidade;
END;
$$;
REVOKE ALL ON FUNCTION private.auditar_registro_selecionado() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.entidades_exclusao_seletiva(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.entidades_exclusao_seletiva(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.listar_registros_manutencao(uuid,text,text,date,date,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.listar_registros_manutencao(uuid,text,text,date,date,integer) TO authenticated;
REVOKE ALL ON FUNCTION private.verificar_vinculos_selecao(uuid,text,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.verificar_vinculos_selecao(uuid,text,uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION private.excluir_enderecos_selecionados(uuid,uuid[],text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.excluir_enderecos_selecionados(uuid,uuid[],text) TO authenticated;
REVOKE ALL ON FUNCTION public.excluir_registros_manutencao(uuid,text,uuid[],text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.excluir_registros_manutencao(uuid,text,uuid[],text) TO authenticated;
