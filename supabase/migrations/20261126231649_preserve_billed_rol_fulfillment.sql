-- A billing launch fixes the commercial snapshot. Warehouse and delivery
-- operators must still be able to fulfil that order after the launch.
CREATE OR REPLACE FUNCTION private.guard_linked_pdv_items()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, private, pg_temp
AS $function$
DECLARE
  linked boolean;
  fulfillment_columns constant text[] := ARRAY[
    'quantidade_aprovada', 'quantidade_retida', 'quantidade_retrabalho', 'quantidade_entregue'
  ];
BEGIN
  IF TG_TABLE_NAME = 'itens_lancamento' THEN
    SELECT EXISTS (
      SELECT FROM public.lancamentos
      WHERE ordem_servico_id IS NOT NULL AND (
        (TG_OP <> 'INSERT' AND id = OLD.lancamento_id)
        OR (TG_OP <> 'DELETE' AND id = NEW.lancamento_id)
      )
    ) INTO linked;
    IF linked AND (TG_OP <> 'INSERT' OR auth.uid() IS NOT NULL) THEN
      RAISE EXCEPTION 'Itens faturados são definidos na OS; não podem ser alterados separadamente';
    END IF;
  ELSE
    SELECT EXISTS (
      SELECT FROM public.lancamentos
      WHERE (TG_OP <> 'INSERT' AND ordem_servico_id = OLD.ordem_servico_id)
         OR (TG_OP <> 'DELETE' AND ordem_servico_id = NEW.ordem_servico_id)
    ) INTO linked;
    IF linked THEN
      IF TG_OP = 'UPDATE' THEN
        IF (to_jsonb(NEW) - 'posicao_prateleira') = (to_jsonb(OLD) - 'posicao_prateleira')
           AND private.can_access_order(NEW.ordem_servico_id)
           AND private.has_any_module_access(ARRAY['ordens','producao','faturamento','caixa','dashboard','relatorios']) THEN
          RETURN NEW;
        END IF;
        -- Only the definer routines that validate quantities and record the
        -- movement may update the delivery/quality counters on billed items.
        IF (to_jsonb(NEW) - fulfillment_columns) = (to_jsonb(OLD) - fulfillment_columns)
           AND CURRENT_USER = pg_get_userbyid((
             SELECT proowner FROM pg_catalog.pg_proc
             WHERE oid = 'public.registrar_entrega_parcial_pedido(uuid,jsonb,text,text,text,boolean,text,uuid,text)'::regprocedure
           )) THEN
          RETURN NEW;
        END IF;
      END IF;
      RAISE EXCEPTION 'Este atendimento já possui lançamento para faturamento; cancele e refaça para alterar os itens';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

-- An occupied storage position and a quality release are independent.
create or replace function public.registrar_posicao_item_rol(
  _item_id uuid,
  _posicao_prateleira text
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_order_id uuid;
  v_status text;
  v_delivery_mode text;
  v_logistics_status text;
  v_position text := nullif(btrim(coalesce(_posicao_prateleira, '')), '');
  v_all_items_positioned boolean := false;
  v_ready_for_customer boolean := false;
  v_delivery_queue_updated boolean := false;
  v_rows integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Sessão autenticada obrigatória' using errcode = '42501';
  end if;

  if not private.has_any_module_access(array['ordens', 'producao', 'faturamento', 'caixa', 'dashboard', 'relatorios']) then
    raise exception 'Sem permissão para atualizar a posição do ROL' using errcode = '42501';
  end if;

  select ordem.id, ordem.status, ordem.entrega_modalidade, ordem.status_logistica
    into v_order_id, v_status, v_delivery_mode, v_logistics_status
  from public.itens_ordem_servico item
  join public.ordens_servico ordem on ordem.id = item.ordem_servico_id
  where item.id = _item_id
  for update of item, ordem;

  if v_order_id is null then
    raise exception 'Item indisponível neste ROL' using errcode = 'P0002';
  end if;

  update public.itens_ordem_servico
     set posicao_prateleira = v_position
   where id = _item_id
     and ordem_servico_id = v_order_id;

  select coalesce(
    bool_and(nullif(btrim(coalesce(posicao_prateleira, '')), '') is not null),
    false
  ), coalesce(bool_and(coalesce(quantidade_retida,0) = 0 AND coalesce(quantidade_retrabalho,0) = 0), false)
    into v_all_items_positioned, v_ready_for_customer
  from public.itens_ordem_servico
  where ordem_servico_id = v_order_id;

  v_ready_for_customer := v_ready_for_customer AND v_all_items_positioned AND v_status NOT IN ('entregue','cancelada');

  if v_ready_for_customer
     and v_delivery_mode = 'entrega'
     and v_logistics_status in ('nao_iniciada', 'aguardando_coleta') then
    update public.ordens_servico
       set status_logistica = 'aguardando_entrega'
     where id = v_order_id
       and status_logistica in ('nao_iniciada', 'aguardando_coleta');
    get diagnostics v_rows = row_count;
    v_delivery_queue_updated := v_rows > 0;
  end if;

  return jsonb_build_object(
    'orderId', v_order_id,
    'allItemsPositioned', v_all_items_positioned,
    'readyForCustomer', v_ready_for_customer,
    'deliveryMode', v_delivery_mode,
    'deliveryQueueUpdated', v_delivery_queue_updated
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.registrar_qualidade_pedido(_ordem_servico_id uuid, _movimentos jsonb, _funcionario_id uuid DEFAULT NULL::uuid, _observacoes text DEFAULT NULL::text, _nova_previsao date DEFAULT NULL::date, _idempotency_key text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'auth', 'pg_temp'
AS $function$
declare
  v_tenant uuid := private.current_tenant_id();
  v_order record;
  v_item jsonb;
  v_item_row record;
  v_resultado text;
  v_origem text;
  v_qty numeric;
  v_reason text;
  v_disponivel numeric;
  v_count integer := 0;
  v_existing integer := 0;
  v_total numeric := 0;
  v_approved numeric := 0;
  v_retained numeric := 0;
  v_rework numeric := 0;
  v_pending numeric := 0;
begin
  if auth.uid() is null
    or v_tenant is null
    or not private.has_any_module_access(array['ordens', 'producao']::text[]) then
    raise exception 'Acesso à qualidade do ROL não autorizado';
  end if;

  if _ordem_servico_id is null
    or jsonb_typeof(_movimentos) is distinct from 'array'
    or jsonb_array_length(_movimentos) not between 1 and 200
    or nullif(trim(_idempotency_key), '') is null
    or char_length(trim(_idempotency_key)) > 200 then
    raise exception 'Dados de qualidade inválidos';
  end if;

  if _nova_previsao is not null and _nova_previsao < current_date then
    raise exception 'A nova previsão não pode estar no passado';
  end if;

  if _funcionario_id is not null and not exists (
    select 1 from public.funcionarios f
     where f.id = _funcionario_id and f.tenant_id = v_tenant and f.ativo
  ) then
    raise exception 'Funcionário fora do escopo autorizado';
  end if;

  select o.id, o.status, o.tenant_id
    into v_order
    from public.ordens_servico o
   where o.id = _ordem_servico_id
     and o.tenant_id = v_tenant
   for update;

  if not found then
    raise exception 'ROL não encontrado nesta empresa';
  end if;

  if not private.can_access_order(_ordem_servico_id) then
    raise exception 'Sem acesso à operação deste ROL' using errcode='42501';
  end if;

  if v_order.status in ('cancelada', 'entregue') then
    raise exception 'Não é possível registrar qualidade neste ROL';
  end if;

  select count(*) into v_existing
    from public.qualidade_movimentos
   where tenant_id = v_tenant
     and ordem_servico_id = _ordem_servico_id
     and idempotency_key = _idempotency_key;

  if v_existing > 0 then
    return jsonb_build_object('movementCount', v_existing, 'idempotent', true);
  end if;

  for v_item in select value from jsonb_array_elements(_movimentos) as entry(value) loop
    v_origem := upper(coalesce(v_item->>'origem', 'PENDENTE'));
    v_resultado := upper(coalesce(v_item->>'resultado', ''));
    v_qty := coalesce((v_item->>'quantidade')::numeric, 0);
    v_reason := nullif(trim(v_item->>'motivo'), '');

    if v_resultado not in ('APROVADO', 'RETIDO', 'RETRABALHO')
      or v_qty <= 0
      or v_qty <> round(v_qty, 3)
      or (v_resultado in ('RETIDO', 'RETRABALHO') and v_reason is null) then
      raise exception 'Resultado de qualidade inválido';
    end if;

    if v_origem not in ('PENDENTE', 'APROVADO', 'RETIDO', 'RETRABALHO') then
      raise exception 'Origem de qualidade inválida';
    end if;

    select i.id, i.quantidade, i.quantidade_aprovada, i.quantidade_retida, i.quantidade_retrabalho, i.quantidade_entregue
      into v_item_row
      from public.itens_ordem_servico i
     where i.id = nullif(trim(v_item->>'item_id'), '')::uuid
       and i.ordem_servico_id = _ordem_servico_id
       and i.tenant_id = v_tenant
     for update;

    if not found then
      raise exception 'Item de qualidade fora do ROL';
    end if;

    if v_origem = v_resultado then
      raise exception 'Escolha uma situação diferente para o item';
    end if;
    v_disponivel := case v_origem
      when 'PENDENTE' then v_item_row.quantidade - greatest(v_item_row.quantidade_aprovada,v_item_row.quantidade_entregue)
                          - v_item_row.quantidade_retida - v_item_row.quantidade_retrabalho
      when 'APROVADO' then v_item_row.quantidade_aprovada - v_item_row.quantidade_entregue
      when 'RETIDO' then v_item_row.quantidade_retida
      when 'RETRABALHO' then v_item_row.quantidade_retrabalho
    end;
    if v_qty > greatest(v_disponivel,0) then
      raise exception 'A quantidade excede o saldo do item na situação de origem';
    end if;

    update public.itens_ordem_servico
       set quantidade_aprovada = quantidade_aprovada
             - case when v_origem = 'APROVADO' then v_qty else 0 end
             + case when v_resultado = 'APROVADO' then v_qty else 0 end,
           quantidade_retida = quantidade_retida
             - case when v_origem = 'RETIDO' then v_qty else 0 end
             + case when v_resultado = 'RETIDO' then v_qty else 0 end,
           quantidade_retrabalho = quantidade_retrabalho
             - case when v_origem = 'RETRABALHO' then v_qty else 0 end
             + case when v_resultado = 'RETRABALHO' then v_qty else 0 end
     where id = v_item_row.id
       and tenant_id = v_tenant;

    insert into public.qualidade_movimentos (
      tenant_id, ordem_servico_id, item_id, origem, resultado, quantidade,
      motivo, nova_previsao, funcionario_id, idempotency_key
    ) values (
      v_tenant, _ordem_servico_id, v_item_row.id, v_origem, v_resultado,
      v_qty, v_reason, _nova_previsao, _funcionario_id, _idempotency_key
    );

    v_count := v_count + 1;
  end loop;

  select coalesce(sum(i.quantidade), 0),
         coalesce(sum(i.quantidade_aprovada), 0),
         coalesce(sum(i.quantidade_retida), 0),
         coalesce(sum(i.quantidade_retrabalho), 0)
    into v_total, v_approved, v_retained, v_rework
    from public.itens_ordem_servico i
   where i.ordem_servico_id = _ordem_servico_id
     and i.tenant_id = v_tenant;

  v_pending := greatest(v_total - v_approved - v_retained - v_rework, 0);

  update public.ordens_servico
     set status_qualidade = case
       when v_pending > 0 then 'em_analise'
       when v_retained > 0 or v_rework > 0 then 'com_pendencias'
       else 'aprovada'
     end,
     status_logistica = case
       when entrega_modalidade = 'entrega' and status_logistica in ('nao_iniciada','aguardando_coleta')
         and v_retained = 0 and v_rework = 0
         and not exists (select from public.itens_ordem_servico i where i.ordem_servico_id = _ordem_servico_id
                         and nullif(btrim(i.posicao_prateleira),'') is null)
       then 'aguardando_entrega' else status_logistica end,
     data_previsao_entrega = coalesce(_nova_previsao, data_previsao_entrega),
     updated_at = now()
   where id = _ordem_servico_id
     and tenant_id = v_tenant;

  return jsonb_build_object(
    'movementCount', v_count,
    'pending', v_pending,
    'status', case
      when v_pending > 0 then 'em_analise'
      when v_retained > 0 or v_rework > 0 then 'com_pendencias'
      else 'aprovada'
    end,
    'idempotent', false
  );
end;
$function$;
