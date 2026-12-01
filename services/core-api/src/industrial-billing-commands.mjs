// Candidate transaction bodies only. The service must prove the authorization
// boundary before calling these; none of these routines starts or commits a tx.
import { ApiError } from "./auth-service.mjs";
import { lockBillingCommand, saveBillingCommand } from "./industrial-billing-idempotency.mjs";
const conflict = () => new ApiError(409, "billing_conflict", "Dados de faturamento indisponíveis ou alterados.");

export async function issueInvoice({ client, account, tenantId }, input) {
  const ids = input.launchIds.map(x => x.toLowerCase()).sort();
  const customer = input.clientId.toLowerCase(), notes = input.notes?.trim() || null;
  const request = { clientId: customer, start: input.start, end: input.end, launchIds: ids, notes };
  const command = { tenantId, actorId: account.id, operation: "issue", key: input.idempotencyKey, request };
  const replay = await lockBillingCommand(client, command);
  const { rows: customers } = await client.query(`select c.id,c.razao_social,c.cpf_cnpj,c.email,c.telefone
    from public.clientes c where c.tenant_id=$1::uuid and c.id=$2::uuid and c.ativo and c.classificacao='industrial' for share`, [tenantId,customer]);
  if (customers.length !== 1) throw conflict();
  if (replay) {
    // Re-check current visibility and links; the outer authorization boundary
    // must additionally prove per-client and per-order permission.
    const { rows: [visible] } = await client.query(`select exists(select 1 from public.faturas f
      where f.id=$1::uuid and f.tenant_id=$2::uuid and f.cliente_id=$3::uuid
        and f.billing_idempotency_key=$4::text and f.periodo_inicio=$5::date and f.periodo_fim=$6::date
        and (select array_agg(lf.lancamento_id::text order by lf.lancamento_id::text)
          from public.lancamentos_fatura lf where lf.tenant_id=f.tenant_id and lf.fatura_id=f.id)=$7::text[]) as allowed`,
    [replay.id,tenantId,customer,input.idempotencyKey,input.start,input.end,ids]);
    if (visible?.allowed !== true) throw conflict();
    return replay;
  }
  // An older writer may have used this key without recording the complete
  // request. Never infer an idempotent success from an incomplete fingerprint.
  const { rows: [legacy] } = await client.query(`select exists(select 1 from public.faturas
    where tenant_id=$1::uuid and billing_idempotency_key=$2::text) as found`, [tenantId,input.idempotencyKey]);
  if (legacy?.found !== false) throw conflict();
  const { rows: launches } = await client.query(`select l.id,l.valor_total,l.status as launch_status,l.fatura_id,l.cliente_id as launch_client,
    o.id as ordem_id,o.numero,o.data_retirada::text,o.status as ordem_status,o.condicao_pagamento,o.status_pagamento,o.valor_pago,
    o.valor_total as ordem_valor,o.cliente_id,
    (o.origem='industrial' and o.operation_type::text='industrial') as industrial,
    (o.valor_total=l.valor_total and l.valor_total>0 and l.valor_total=trunc(l.valor_total,2)
      and l.valor_total::text not in ('NaN','Infinity','-Infinity')) as total_ok,
    (coalesce(o.valor_pago,0)=0 and coalesce(o.status_pagamento,'pendente') not in ('pago','cancelado')) as unpaid
    from public.lancamentos l join public.ordens_servico o on o.id=l.ordem_servico_id and o.tenant_id=l.tenant_id
    where l.tenant_id=$1::uuid and l.id=any($2::uuid[]) order by l.id for update of l,o`, [tenantId,ids]);
  if (launches.length !== ids.length) throw conflict();
  if (new Set(launches.map(row => row.ordem_id)).size !== launches.length) throw conflict();
  // Lock existing item rows before both validation and snapshot construction.
  // FK/insert races and visibility still require explicit DB review.
  await client.query(`select i.id from public.itens_lancamento i
    where i.tenant_id=$1::uuid and i.lancamento_id=any($2::uuid[]) order by i.id for update`, [tenantId,ids]);
  for (const row of launches) {
    if (row.cliente_id !== customer || row.launch_client !== customer || !row.industrial || !row.total_ok ||
      typeof row.data_retirada !== 'string' || row.data_retirada < input.start || row.data_retirada > input.end || row.condicao_pagamento !== 'faturado' ||
      !row.ordem_status || ['cancelada','cancelado'].includes(row.ordem_status) || row.launch_status !== 'pendente' || row.fatura_id || row.unpaid !== true) throw conflict();
    const { rows: [snapshot] } = await client.query(`select count(*)::int as count,
      coalesce(sum(i.subtotal),0)=$3::numeric as total_ok,
      coalesce(bool_and(coalesce(i.subtotal >= 0 and i.subtotal = trunc(i.subtotal,2)
        and i.subtotal::text not in ('NaN','Infinity','-Infinity')
        and i.quantidade > 0 and i.quantidade::text not in ('NaN','Infinity','-Infinity')
        and i.preco_unitario >= 0 and i.preco_unitario::text not in ('NaN','Infinity','-Infinity'),false)),false) as lines_ok
      from public.itens_lancamento i where i.tenant_id=$1::uuid and i.lancamento_id=$2::uuid`,
    [tenantId,row.id,row.valor_total]);
    if (!snapshot?.count || snapshot.total_ok !== true || snapshot.lines_ok !== true) throw conflict();
  }
  const { rows: [result] } = await client.query(`insert into public.faturas
    (tenant_id,cliente_id,periodo_inicio,periodo_fim,valor_total,status,relatorio_gerado,relatorio_data,tipo_relatorio,
     itens_snapshot,snapshot_cliente,observacao_fatura,billing_idempotency_key,fechamento_aprovado_em,fechamento_aprovado_por)
    select $1::uuid,$2::uuid,$3::date,$4::date,sum(l.valor_total),'relatorio_gerado',true,now(),
      coalesce((select nullif(tipo_relatorio,'') from public.configuracoes_cliente where tenant_id=$1::uuid and cliente_id=$2::uuid limit 1),'detalhado'),
      (select jsonb_agg(jsonb_build_object('id',i.id,'lancamento_id',i.lancamento_id,'ordem_servico_id',o.id,
        'numero_rol',o.numero,'data_rol',o.data_retirada,'produto',i.produto_nome,'quantidade',i.quantidade,
        'unidade',i.unidade,'valor_unitario',i.preco_unitario,'valor_total',i.subtotal) order by i.id)
       from public.itens_lancamento i join public.lancamentos l2 on l2.id=i.lancamento_id and l2.tenant_id=i.tenant_id
       join public.ordens_servico o on o.id=l2.ordem_servico_id and o.tenant_id=l2.tenant_id
       where i.tenant_id=$1::uuid and i.lancamento_id=any($9::uuid[])),
      $5::jsonb,$6::text,$7::text,now(),$8::uuid
    from public.lancamentos l where l.tenant_id=$1::uuid and l.id=any($9::uuid[])
    returning id,valor_total,operation_type::text as operation_type`, [tenantId,customer,input.start,input.end,JSON.stringify(customers[0]),notes,input.idempotencyKey,account.id,ids]);
  if (!result || result.operation_type !== "industrial") throw conflict();
  const updated = await client.query(`update public.lancamentos set fatura_id=$3::uuid,status='faturado'
    where tenant_id=$1::uuid and id=any($2::uuid[]) and fatura_id is null and status='pendente'`, [tenantId,ids,result.id]);
  if (updated.rowCount !== ids.length) throw conflict();
  const links = await client.query(`insert into public.lancamentos_fatura(tenant_id,lancamento_id,fatura_id)
    select $1::uuid,x,$3::uuid from unnest($2::uuid[]) x`, [tenantId,ids,result.id]);
  if (links.rowCount !== ids.length) throw conflict();
  const output = { id:result.id, valorTotal:result.valor_total, quantidadeLancamentos:ids.length, idempotent:false };
  await saveBillingCommand(client, { ...command, result: output });
  return output;
}

export async function receiveInvoice({ client, account, tenantId }, input) {
  const invoice = input.invoiceId.toLowerCase(), cash = input.cashRegisterId.toLowerCase();
  const ref = input.reference?.trim() || null, notes = input.notes?.trim() || null;
  const request = { invoiceId: invoice, cashRegisterId: cash, amount: input.amount, paymentDate: input.paymentDate,
    paymentMethod: input.paymentMethod, reference: ref, notes, expectedVersion: input.expectedVersion };
  const command = { tenantId, actorId: account.id, operation: "receive", key: input.idempotencyKey, request };
  const replay = await lockBillingCommand(client, command);
  const { rows: [finger] } = await client.query(`select md5(jsonb_build_object('fatura_id',$1::uuid,'caixa_id',$2::uuid,
    'valor',$3::numeric,'data_pagamento',$4::date,'forma_pagamento',$5::text,'referencia',$6::text,
    'observacoes',$7::text,'versao_esperada',$8::integer)::text) as value`,
  [invoice,cash,input.amount,input.paymentDate,input.paymentMethod,ref,notes,input.expectedVersion]);
  const { rows: invoices } = await client.query(`select f.*,
    (f.valor_total>0 and f.valor_total=trunc(f.valor_total,2) and f.valor_pago>=0
      and f.valor_pago=trunc(f.valor_pago,2) and f.valor_pago<=f.valor_total
      and f.valor_total::text not in ('NaN','Infinity','-Infinity')
      and f.valor_pago::text not in ('NaN','Infinity','-Infinity')
      and f.valor_total-f.valor_pago >= $3::numeric) as amount_ok,
    ($4::date <= (now() at time zone 'America/Sao_Paulo')::date) as date_ok
    from public.faturas f join public.clientes c on c.id=f.cliente_id and c.tenant_id=f.tenant_id
    where f.id=$1::uuid and f.tenant_id=$2::uuid and f.operation_type::text='industrial'
      and c.classificacao='industrial' for update of f`, [invoice,tenantId,input.amount,input.paymentDate]);
  if (invoices.length !== 1) throw conflict();
  const f = invoices[0];
  const { rows: previous } = await client.query(`select criado_por,fatura_id,request_fingerprint,resultado
    from public.fatura_pagamentos where tenant_id=$1::uuid and idempotency_key=$2`, [tenantId,input.idempotencyKey]);
  if (replay) {
    if (previous.length !== 1 || previous[0].criado_por !== account.id || previous[0].fatura_id !== invoice ||
        previous[0].request_fingerprint !== finger.value || previous[0].resultado?.pagamentoId !== replay.pagamentoId) throw conflict();
    return replay;
  }
  // A legacy payment without a ledger entry cannot prove full replay safety.
  if (previous.length) throw conflict();
  if (!f.status || f.status === 'cancelado' || !['pendente','parcial'].includes(f.status_pagamento) || f.asaas_charge_id ||
      f.versao_financeira !== input.expectedVersion || !f.amount_ok || !f.date_ok) throw conflict();
  const { rows: [charges] } = await client.query(`select exists(select 1 from public.asaas_charges
    where tenant_id=$1::uuid and external_reference like 'fatura:' || $2::uuid::text || ':%') as found`, [tenantId,invoice]);
  if (charges?.found !== false) throw conflict();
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
  await saveBillingCommand(client, { ...command, result });
  return result;
}
