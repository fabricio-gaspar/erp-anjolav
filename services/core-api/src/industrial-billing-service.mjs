import { ApiError } from "./auth-service.mjs";
import { guardContext } from "./pdv-service.mjs";
import { issueInvoice, receiveInvoice } from "./industrial-billing-commands.mjs";

// This service runs exclusively in the transaction and role established by auth.
// Legacy SECURITY DEFINER billing routines are never invoked or granted here.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9:._-]{8,200}$/;
const bad = () => new ApiError(400, "invalid_request", "Parâmetros de faturamento inválidos.");
const denied = () => new ApiError(403, "billing_forbidden", "Faturamento não autorizado nesta empresa e operação.");
const unavailable = () => new ApiError(503, "billing_security_unavailable", "Segurança do faturamento indisponível.");
function fields(value, allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(k => !allowed.includes(k))) throw bad();
}
function id(value) { if (typeof value !== "string" || !UUID.test(value)) throw bad(); return value.toLowerCase(); }
function date(value) {
  if (typeof value !== "string" || value.startsWith("0000-") || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw bad();
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value) throw bad();
  return value;
}
function period(input) {
  const start = date(input.start), end = date(input.end);
  if (start > end || (Date.parse(end) - Date.parse(start)) / 86400000 > 366) throw bad();
  return { start, end };
}
function page(input) {
  const page = input.page ?? 1, size = input.size ?? 25;
  if (!Number.isInteger(page) || page < 1 || page > 10000 || !Number.isInteger(size) || size < 1 || size > 100) throw bad();
  return { limit: size, offset: (page - 1) * size };
}
function optionalText(value, max) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.includes("\0") || value.length > max) throw bad();
  return value.trim() || null;
}
function key(value) { if (typeof value !== "string" || !KEY.test(value)) throw bad(); return value; }
function amount(value) {
  if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,9})\.\d{2}$/.test(value) || value === "0.00") throw bad();
  return value;
}
const common = ["accessToken", "tenantId"];
const listingTables = ["public.ordens_servico", "public.clientes", "public.lancamentos"];
const industrial = "lower(coalesce(o.origem, 'industrial')) not in ('residencial','loja') and (o.operation_type is null or o.operation_type::text = 'industrial')";
// This is a preliminary screen only. Issue also validates item snapshots and
// authorization inside the transaction; a null reason is not an approval.
const blockingReason = `case
  when not coalesce(c.ativo, false) then 'Cliente inativo'
  when o.origem is distinct from 'industrial' or o.operation_type::text is distinct from 'industrial' then 'Origem ou operação não industrial'
  when o.status is null or o.status in ('','cancelada','cancelado') then 'ROL cancelado ou sem status'
  when o.condicao_pagamento is distinct from 'faturado' then 'Pagamento fora do faturamento'
  when coalesce(o.valor_total,0)<=0 or o.valor_total::text in ('NaN','Infinity','-Infinity') then 'Valor inválido'
  when coalesce(o.valor_pago,0)<>0 or coalesce(o.status_pagamento,'pendente') in ('pago','cancelado') then 'ROL pago ou cancelado'
  when l.id is null then 'Lançamento ausente'
  when l.cliente_id is distinct from o.cliente_id then 'Cliente do lançamento divergente'
  when l.fatura_id is not null or l.status='faturado' then 'Já incluído em fatura'
  when l.status is distinct from 'pendente' then 'Lançamento indisponível'
  when l.valor_total is distinct from o.valor_total or l.valor_total<>trunc(l.valor_total,2)
    or l.valor_total::text in ('NaN','Infinity','-Infinity') then 'Valor do lançamento divergente'
  else null end`;

export function createIndustrialBillingService({ authService }) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate é obrigatório");
  async function scoped(input, { tables, modules = ["faturamento"], cash = false, readOnly = false }, action) {
    const tenantId = id(input.tenantId);
    if (typeof input.accessToken !== "string" || !input.accessToken) throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
    return authService.authenticate(input.accessToken, async ({ client, account }) => {
      await client.query("set local search_path = pg_catalog");
      await guardContext(client);
      const { rows: [s] } = await client.query(`select current_user='anjolav_api' as api,
        current_database() ~ '^anjolav_acl_clone_[a-z0-9_]+$' as clone,
        auth.uid()=$1::uuid as actor, private.current_tenant_id()=$2::uuid as tenant,
        private.has_any_module_access($3::text[]) as module,
        private.can_access_area('industrial') as area,
        (not $4::boolean or private.has_any_module_access(array['caixa']::text[])) as cash,
        coalesce((select bool_and(coalesce(row_security_active(to_regclass(t)),false)) from unnest($5::text[]) t),false) as rls`,
      [account.id, tenantId, modules, cash, tables]);
      if (s?.api !== true || s?.clone !== true || s?.rls !== true) throw unavailable();
      if (s.actor !== true || s.tenant !== true || s.module !== true || s.area !== true || s.cash !== true) throw denied();
      return action({ client, account, tenantId });
    }, { readOnly });
  }

  async function clients(input) {
    fields(input, [...common, "start", "end", "page", "size"]);
    const { start, end } = period(input), { limit, offset } = page(input);
    return scoped(input, { tables: listingTables, readOnly: true }, async ({ client, tenantId }) => {
      const { rows } = await client.query(`with movements as (
        select c.id,c.razao_social,c.cpf_cnpj,c.classificacao,o.valor_total,
          (${blockingReason} is null) as elegivel
        from public.ordens_servico o join public.clientes c on c.id=o.cliente_id and c.tenant_id=o.tenant_id
        left join public.lancamentos l on l.ordem_servico_id=o.id and l.tenant_id=o.tenant_id
        where o.tenant_id=$1::uuid and o.tenant_id=private.current_tenant_id()
          and c.classificacao='industrial' and o.data_retirada between $2::date and $3::date and ${industrial}
      ), grouped as (select id as cliente_id,razao_social,cpf_cnpj,classificacao,count(*)::int as movimentos,
        count(*) filter(where elegivel)::int as faturaveis,count(*) filter(where not coalesce(elegivel,false))::int as nao_faturaveis,
        coalesce(sum(valor_total) filter(where elegivel),0) as valor_faturavel
        from movements group by id,razao_social,cpf_cnpj,classificacao)
      select *,count(*) over()::int as total from grouped order by lower(razao_social),cliente_id limit $4 offset $5`,
      [tenantId, start, end, limit, offset]);
      return { items: rows.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "total"))), total: rows[0]?.total ?? (offset === 0 ? 0 : null) };
    });
  }
  async function rolls(input) {
    fields(input, [...common, "clientId", "start", "end", "page", "size"]);
    const customer = id(input.clientId), { start, end } = period(input), { limit, offset } = page(input);
    return scoped(input, { tables: listingTables, readOnly: true }, async ({ client, tenantId }) => {
      const { rows } = await client.query(`select o.id as ordem_id,o.numero,o.data_retirada,o.status,o.condicao_pagamento,
        o.valor_total,o.valor_pago,l.id as lancamento_id,l.fatura_id,
        ${blockingReason} as motivo_bloqueio,
        count(*) over()::int as total
        from public.ordens_servico o join public.clientes c on c.id=o.cliente_id and c.tenant_id=o.tenant_id
        left join public.lancamentos l on l.ordem_servico_id=o.id and l.tenant_id=o.tenant_id
        where o.tenant_id=$1::uuid and o.tenant_id=private.current_tenant_id() and o.cliente_id=$2::uuid
          and c.classificacao='industrial' and o.data_retirada between $3::date and $4::date and ${industrial}
        order by o.data_retirada,o.numero,o.id limit $5 offset $6`, [tenantId, customer, start, end, limit, offset]);
      return { items: rows.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "total"))), total: rows[0]?.total ?? (offset === 0 ? 0 : null) };
    });
  }
  async function invoices(input) {
    fields(input, [...common, "start", "end", "page", "size"]);
    const { start, end } = period(input), { limit, offset } = page(input);
    return scoped(input, { tables: ["public.faturas", "public.clientes"], readOnly: true }, async ({ client, tenantId }) => {
      const { rows } = await client.query(`select f.id,f.cliente_id,f.periodo_inicio,f.periodo_fim,f.valor_total,
        f.valor_pago,f.status,f.status_pagamento,f.versao_financeira,f.data_vencimento,f.created_at,
        c.razao_social,count(*) over()::int as total from public.faturas f
        join public.clientes c on c.id=f.cliente_id and c.tenant_id=f.tenant_id
        where f.tenant_id=$1::uuid and f.tenant_id=private.current_tenant_id() and c.classificacao='industrial'
          and f.operation_type::text='industrial' and f.periodo_inicio<=$3::date and f.periodo_fim>=$2::date
        order by f.created_at desc,f.id desc limit $4 offset $5`, [tenantId,start,end,limit,offset]);
      return { items: rows.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "total"))), total: rows[0]?.total ?? (offset === 0 ? 0 : null) };
    });
  }

  // Per-client and per-order authorization currently depends on two quarantined
  // privileged functions whose definitions are absent from this checkout.
  // RLS being active is not proof that its policies implement those checks.
  // Deliberately non-configurable: no writes until an independently audited
  // authorization boundary and least-privilege write policies exist.
  async function requireAuditedWriteBoundary() { throw unavailable(); }

  async function issue(input) {
    fields(input, [...common,"clientId","start","end","launchIds","idempotencyKey","notes"]);
    id(input.clientId); period(input); key(input.idempotencyKey); optionalText(input.notes,2000);
    if (!Array.isArray(input.launchIds) || input.launchIds.length < 1 || input.launchIds.length > 100) throw bad();
    const ids = input.launchIds.map(id);
    if (new Set(ids).size !== ids.length) throw bad();
    return scoped(input, { tables: [...listingTables,"public.faturas","public.itens_lancamento","public.lancamentos_fatura","public.configuracoes_cliente","private.industrial_billing_command_ledger"] },
      async (ctx) => { await requireAuditedWriteBoundary(); return issueInvoice(ctx, input); });
  }
  async function settle(input) {
    fields(input, [...common,"invoiceId","cashRegisterId","amount","paymentDate","paymentMethod","reference","notes","expectedVersion","idempotencyKey"]);
    id(input.invoiceId); id(input.cashRegisterId); amount(input.amount); date(input.paymentDate); key(input.idempotencyKey);
    optionalText(input.reference,160); optionalText(input.notes,1000);
    if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0 || input.expectedVersion > 2147483647 ||
      !["PIX","TRANSFERENCIA","BOLETO","CARTAO_CREDITO","CARTAO_DEBITO","DINHEIRO","OUTRO"].includes(input.paymentMethod)) throw bad();
    return scoped(input, { tables: ["public.faturas","public.clientes","public.caixas","public.caixa_movimentacoes","public.fatura_pagamentos","public.asaas_charges","private.industrial_billing_command_ledger"],
      modules: ["faturamento","contas_receber"], cash: true }, async (ctx) => { await requireAuditedWriteBoundary(); return receiveInvoice(ctx, input); });
  }
  return { clients, rolls, invoices, issue, settle };
}
