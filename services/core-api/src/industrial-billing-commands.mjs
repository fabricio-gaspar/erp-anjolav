// Candidate transaction bodies only. The service must prove the authorization
// boundary before calling these; none of these routines starts or commits a tx.
import { ApiError } from "./auth-service.mjs";
const conflict = () => new ApiError(409, "billing_conflict", "Dados de faturamento indisponíveis ou alterados.");

export async function issueInvoice({ client, account, tenantId }, input) {
  const ids = input.launchIds.map(x => x.toLowerCase()).sort();
  const customer = input.clientId.toLowerCase(), notes = input.notes?.trim() || null;
  await client.query("select pg_advisory_xact_lock(hashtextextended($1::text,0))", [`${tenantId}:${input.idempotencyKey}`]);
  const { rows: previous } = await client.query(`select id,valor_total,cliente_id,periodo_inicio::text,periodo_fim::text,
    (select array_agg(lf.lancamento_id::text order by lf.lancamento_id::text) from public.lancamentos_fatura lf
      where lf.tenant_id=f.tenant_id and lf.fatura_id=f.id) as ids
    from public.faturas f where f.tenant_id=$1::uuid and f.billing_idempotency_key=$2`, [tenantId,input.idempotencyKey]);
  if (previous.length) {
    const p = previous[0];
    if (p.cliente_id !== customer || p.periodo_inicio !== input.start || p.periodo_fim !== input.end ||
      JSON.stringify(p.ids) !== JSON.stringify(ids)) throw conflict();
    return { id:p.id, valorTotal:p.valor_total, quantidadeLancamentos:ids.length, idempotent:true };
  }
  const { rows: customers } = await client.query(`select c.id,c.razao_social,c.cpf_cnpj,c.email,c.telefone
    from public.clientes c where c.tenant_id=$1::uuid and c.id=$2::uuid and c.ativo and c.classificacao='industrial' for share`, [tenantId,customer]);
  if (customers.length !== 1) throw conflict();
  const { rows: launches } = await client.query(`select l.id,l.valor_total,l.status as launch_status,l.fatura_id,l.cliente_id as launch_client,
    o.id as ordem_id,o.numero,o.data_retirada::text,o.status as ordem_status,o.condicao_pagamento,o.status_pagamento,o.valor_pago,
    o.valor_total as ordem_valor,o.cliente_id,
    (lower(coalesce(o.origem,'industrial')) not in ('residencial','loja') and
      (o.operation_type is null or o.operation_type::text='industrial')) as industrial,
    (o.valor_total=l.valor_total and l.valor_total>0) as total_ok
    from public.lancamentos l join public.ordens_servico o on o.id=l.ordem_servico_id and o.tenant_id=l.tenant_id
    where l.tenant_id=$1::uuid and l.id=any($2::uuid[]) order by l.id for update of l,o`, [tenantId,ids]);
  if (launches.length !== ids.length) throw conflict();
  const items = [];
  for (const row of launches) {
    if (row.cliente_id !== customer || row.launch_client !== customer || !row.industrial || !row.total_ok ||
      row.data_retirada < input.start || row.data_retirada > input.end || row.condicao_pagamento !== 'faturado' ||
      row.ordem_status === 'cancelada' || row.launch_status !== 'pendente' || row.fatura_id ||
      Number(row.valor_pago ?? 0) > 0 || row.status_pagamento === 'pago') throw conflict();
    const { rows: [snapshot] } = await client.query(`select count(*)::int as count,
      round(coalesce(sum(i.subtotal),0),2)=round($3::numeric,2) as total_ok,
      coalesce(jsonb_agg(jsonb_build_object('id',i.id,'lancamento_id',i.lancamento_id,'ordem_servico_id',$4::uuid,
       'numero_rol',$5::text,'data_rol',$6::date,'produto',i.produto_nome,'quantidade',i.quantidade,
       'unidade',i.unidade,'valor_unitario',i.preco_unitario,'valor_total',i.subtotal) order by i.id),'[]'::jsonb) as items
      from public.itens_lancamento i where i.tenant_id=$1::uuid and i.lancamento_id=$2::uuid`,
    [tenantId,row.id,row.valor_total,row.ordem_id,String(row.numero),row.data_retirada]);
    if (!snapshot.count || !snapshot.total_ok) throw conflict();
    items.push(...snapshot.items);
  }
  const { rows: [result] } = await client.query(`insert into public.faturas
    (tenant_id,cliente_id,periodo_inicio,periodo_fim,valor_total,status,relatorio_gerado,relatorio_data,tipo_relatorio,
     itens_snapshot,snapshot_cliente,observacao_fatura,billing_idempotency_key,fechamento_aprovado_em,fechamento_aprovado_por)
    select $1::uuid,$2::uuid,$3::date,$4::date,sum(l.valor_total),'relatorio_gerado',true,now(),
      coalesce((select nullif(tipo_relatorio,'') from public.configuracoes_cliente where tenant_id=$1::uuid and cliente_id=$2::uuid limit 1),'detalhado'),
      $5::jsonb,$6::jsonb,$7::text,$8::text,now(),$9::uuid
    from public.lancamentos l where l.tenant_id=$1::uuid and l.id=any($10::uuid[])
    returning id,valor_total`, [tenantId,customer,input.start,input.end,JSON.stringify(items),JSON.stringify(customers[0]),notes,input.idempotencyKey,account.id,ids]);
  if (!result) throw conflict();
  const updated = await client.query(`update public.lancamentos set fatura_id=$3::uuid,status='faturado'
    where tenant_id=$1::uuid and id=any($2::uuid[]) and fatura_id is null and status='pendente'`, [tenantId,ids,result.id]);
  if (updated.rowCount !== ids.length) throw conflict();
  const links = await client.query(`insert into public.lancamentos_fatura(tenant_id,lancamento_id,fatura_id)
    select $1::uuid,x,$3::uuid from unnest($2::uuid[]) x`, [tenantId,ids,result.id]);
  if (links.rowCount !== ids.length) throw conflict();
  return { id:result.id, valorTotal:result.valor_total, quantidadeLancamentos:ids.length, idempotent:false };
}

export async function receiveInvoice({ client, account, tenantId }, input) {
  const invoice = input.invoiceId.toLowerCase(), cash = input.cashRegisterId.toLowerCase();
  const ref = input.reference?.trim() || null, notes = input.notes?.trim() || null;
  await client.query("select pg_advisory_xact_lock(hashtextextended($1::text,0))", [`${tenantId}:fatura_recebimento:${input.idempotencyKey}`]);
  const { rows: [finger] } = await client.query(`select md5(jsonb_build_object('fatura_id',$1::uuid,'caixa_id',$2::uuid,
    'valor',$3::numeric,'data_pagamento',$4::date,'forma_pagamento',$5::text,'referencia',$6::text,
    'observacoes',$7::text,'versao_esperada',$8::integer)::text) as value`,
  [invoice,cash,input.amount,input.paymentDate,input.paymentMethod,ref,notes,input.expectedVersion]);
  const { rows: invoices } = await client.query(`select f.*,
    (f.valor_total>0 and f.valor_total-f.valor_pago >= $3::numeric) as amount_ok,
    ($4::date <= (now() at time zone 'America/Sao_Paulo')::date) as date_ok
    from public.faturas f join public.clientes c on c.id=f.cliente_id and c.tenant_id=f.tenant_id
    where f.id=$1::uuid and f.tenant_id=$2::uuid and f.operation_type::text='industrial'
      and c.classificacao='industrial' for update of f`, [invoice,tenantId,input.amount,input.paymentDate]);
  if (invoices.length !== 1) throw conflict();
  const f = invoices[0];
  const { rows: previous } = await client.query(`select criado_por,fatura_id,request_fingerprint,resultado
    from public.fatura_pagamentos where tenant_id=$1::uuid and idempotency_key=$2`, [tenantId,input.idempotencyKey]);
  if (previous.length) {
    const p = previous[0];
    if (p.criado_por !== account.id || p.fatura_id !== invoice || p.request_fingerprint !== finger.value) throw conflict();
    return { ...p.resultado, idempotent:true };
  }
  if (f.status === 'cancelado' || ['cancelado','pago'].includes(f.status_pagamento) || f.asaas_charge_id ||
      f.versao_financeira !== input.expectedVersion || !f.amount_ok || !f.date_ok) throw conflict();
  const { rows: [charges] } = await client.query(`select exists(select 1 from public.asaas_charges
    where tenant_id=$1::uuid and external_reference like 'fatura:' || $2::uuid::text || ':%') as found`, [tenantId,invoice]);
  if (charges.found) throw conflict();
  const { rows: registers } = await client.query(`select c.*,
    ($3::date >= (c.data_abertura at time zone 'America/Sao_Paulo')::date) as date_ok
    from public.caixas c where c.id=$1::uuid and c.tenant_id=$2::uuid and c.status='ABERTO' and c.modelo='compartilhado' for update`,
  [cash,tenantId,input.paymentDate]);
  if (registers.length !== 1 || !registers[0].date_ok ||
      (registers[0].operation_type && registers[0].operation_type !== f.operation_type) ||
      (registers[0].unidade_id && registers[0].unidade_id !== f.unidade_id)) throw conflict();
  const { rows: [movement] } = await client.query(`insert into public.caixa_movimentacoes
    (caixa_id,tenant_id,tipo,valor,descricao,forma_pagamento,cliente_id,categoria_id,centro_custo_id,criado_por,ocorrido_em,referencia,operation_type,evento_pagamento)
    values($1::uuid,$2::uuid,'FATURA_RECEBIMENTO',$3::numeric,'Recebimento manual da fatura ' || $4::uuid::text,
      $5::text,$6::uuid,$7::uuid,$8::uuid,$9::uuid,now(),'fatura:' || $4::uuid::text,$10,'CONFIRMACAO') returning id`,
  [cash,tenantId,input.amount,invoice,input.paymentMethod,f.cliente_id,f.categoria_id,f.centro_custo_id,account.id,f.operation_type]);
  const { rows: [updated] } = await client.query(`update public.faturas set valor_pago=valor_pago+$3::numeric,
    status_pagamento=case when valor_pago+$3::numeric=valor_total then 'pago' else 'parcial' end,
    data_pagamento=$4::date,versao_financeira=versao_financeira+1
    where tenant_id=$1::uuid and id=$2::uuid and versao_financeira=$5::int
    returning id,status,status_pagamento,valor_total,valor_pago,(valor_total-valor_pago) as saldo,versao_financeira`,
  [tenantId,invoice,input.amount,input.paymentDate,input.expectedVersion]);
  if (!updated) throw conflict();
  const { rows: [payment] } = await client.query(`select gen_random_uuid() as id`);
  const result = { id:updated.id,pagamentoId:payment.id,status:updated.status,statusPagamento:updated.status_pagamento,
    valor:updated.valor_total,valorPago:updated.valor_pago,saldo:updated.saldo,versao:updated.versao_financeira,idempotent:false };
  await client.query(`insert into public.fatura_pagamentos(id,tenant_id,fatura_id,caixa_id,caixa_movimentacao_id,valor,
    data_pagamento,forma_pagamento,referencia,observacoes,criado_por,idempotency_key,request_fingerprint,resultado)
    values($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::numeric,$7::date,$8::text,$9::text,$10::text,
      $11::uuid,$12::text,$13::text,$14::jsonb)`,
  [payment.id,tenantId,invoice,cash,movement.id,input.amount,input.paymentDate,input.paymentMethod,ref,notes,account.id,input.idempotencyKey,finger.value,JSON.stringify(result)]);
  return result;
}
