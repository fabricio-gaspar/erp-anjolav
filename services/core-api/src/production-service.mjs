import { ApiError } from "./auth-service.mjs";
import { guardContext } from "./pdv-service.mjs";

// DEV-only HTTP adapter; the database remains the authority for RLS and business rules.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9:._-]{8,180}$/;
const STAGES = ["retirada", "separacao", "lavagem", "secagem", "passadoria", "embalagem", "expedicao"];
const bad = () => new ApiError(400, "invalid_request", "Parâmetros de produção inválidos.");
const forbidden = () => new ApiError(403, "production_forbidden", "Operação não autorizada nesta empresa e área.");
const missing = () => new ApiError(404, "production_not_found", "Registro indisponível.");
const unavailable = () => new ApiError(503, "production_security_unavailable", "Segurança da produção indisponível.");
const conflict = () => new ApiError(409, "production_conflict", "A etapa mudou ou o comando já foi processado. Consulte a produção novamente.");
function keys(value, allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((k) => !allowed.includes(k))) throw bad();
}
function id(value) { if (typeof value !== "string" || !UUID.test(value)) throw bad(); return value.toLowerCase(); }
function optionalId(value) { return value == null ? null : id(value); }
function text(value, max) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.includes("\0") || value.trim().length > max) throw bad();
  return value.trim() || null;
}
const common = ["accessToken", "tenantId", "area"];
const orderTables = ["public.ordens_servico", "public.clientes"];
const scopeSql = `o.tenant_id=$1::uuid and o.tenant_id=private.current_tenant_id()
  and c.tenant_id=o.tenant_id
  and (($2='industrial' and o.origem='industrial' and c.classificacao='industrial')
    or ($2='residencial' and o.origem in ('residencial','loja') and c.classificacao in ('residencial','domestico')))
  and private.can_access_area(c.classificacao)`;

export function createProductionService({ authService }) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate é obrigatório");
  async function scoped(input, tables, action, readOnly = false) {
    if (typeof input.accessToken !== "string" || !input.accessToken) throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
    const tenantId = id(input.tenantId), area = input.area;
    if (!["industrial", "residencial"].includes(area)) throw bad();
    return authService.authenticate(input.accessToken, async ({ client, account }) => {
      await client.query("set local search_path = pg_catalog");
      await guardContext(client);
      const { rows: [s] } = await client.query(`select current_user='anjolav_api' as api,
        (current_database()='anjolav_dev_proprio' or current_database() ~ '^anjolav_acl_clone_[a-z0-9_]+$') as dev_database,
        auth.uid()=$1::uuid as actor, private.current_tenant_id()=$2::uuid as tenant,
        private.has_any_module_access(array['producao']::text[]) as module, private.can_access_area($3::text) as area,
        coalesce((select bool_and(coalesce(row_security_active(to_regclass(t)),false)) from unnest($4::text[]) t),false) as rls`,
      [account.id, tenantId, area, tables]);
      if (s?.api !== true || s?.dev_database !== true || s?.rls !== true) throw unavailable();
      if (s.actor !== true || s.tenant !== true || s.module !== true || s.area !== true) throw forbidden();
      return action({ client, tenantId, area });
    }, { readOnly });
  }
  async function lockedOrders(ctx, ids) {
    // Lock orders first, then distinct clients in their own stable ID order.
    const { rows } = await ctx.client.query(`select o.id,o.status,o.cliente_id from public.ordens_servico o
      join public.clientes c on c.id=o.cliente_id and c.tenant_id=o.tenant_id
      where ${scopeSql} and o.id=any($3::uuid[]) order by o.id for update of o`, [ctx.tenantId, ctx.area, ids]);
    if (rows.length !== ids.length) throw missing();
    const clientIds = [...new Set(rows.map((row) => row.cliente_id))].sort();
    const clients = await ctx.client.query(`select c.id from public.clientes c
      where c.tenant_id=$1::uuid and c.id=any($2::uuid[]) order by c.id for update`, [ctx.tenantId, clientIds]);
    if (clients.rows.length !== clientIds.length) throw missing();
    // Re-evaluate scope after waiting for client locks; READ COMMITTED permits
    // classification to have changed since the first statement.
    const checked = await ctx.client.query(`select o.id,o.status from public.ordens_servico o
      join public.clientes c on c.id=o.cliente_id and c.tenant_id=o.tenant_id
      where ${scopeSql} and o.id=any($3::uuid[]) order by o.id`, [ctx.tenantId, ctx.area, ids]);
    if (checked.rows.length !== ids.length) throw missing();
    return checked.rows;
  }
  async function orders(input) {
    keys(input, [...common, "afterId", "stage"]);
    const after = optionalId(input.afterId), stage = input.stage == null ? null : input.stage;
    if (stage !== null && !STAGES.includes(stage)) throw bad();
    return scoped(input, orderTables, async ({ client, tenantId, area }) => {
      const { rows } = await client.query(`select o.id,o.numero,o.status,o.data_previsao_entrega,
        c.razao_social,c.nome_fantasia from public.ordens_servico o
        join public.clientes c on c.id=o.cliente_id and c.tenant_id=o.tenant_id
        where ${scopeSql} and o.status=any($3::text[]) and ($4::text is null or o.status=$4)
          and ($5::uuid is null or o.id>$5::uuid) order by o.id limit 101`,
      [tenantId, area, STAGES, stage, after]);
      const items = rows.slice(0, 100);
      return { items, next: rows.length > 100 ? items.at(-1).id : null };
    }, true);
  }
  async function batches(input) {
    keys(input, [...common, "afterId"]);
    const after = optionalId(input.afterId);
    return scoped(input, [...orderTables, "public.lotes_ordens", "public.lotes_producao"], async ({ client, tenantId, area }) => {
      const { rows } = await client.query(`select b.id,b.numero_lote,b.status,b.etapa_atual,b.created_at
        from public.lotes_producao b where b.tenant_id=$1::uuid and b.tenant_id=private.current_tenant_id()
        and ($3::uuid is null or b.id>$3::uuid) and exists (
          select 1 from public.lotes_ordens lo join public.ordens_servico o on o.id=lo.ordem_servico_id and o.tenant_id=lo.tenant_id
          join public.clientes c on c.id=o.cliente_id and c.tenant_id=o.tenant_id
          where lo.lote_id=b.id and lo.tenant_id=b.tenant_id and ${scopeSql})
        order by b.id limit 101`, [tenantId, area, after]);
      const items = rows.slice(0, 100);
      return { items, next: rows.length > 100 ? items.at(-1).id : null };
    }, true);
  }
  async function items(input) {
    keys(input, [...common, "orderId", "afterId"]);
    const orderId = id(input.orderId), after = optionalId(input.afterId);
    return scoped(input, [...orderTables, "public.itens_ordem_servico"], async ({ client, tenantId, area }) => {
      const { rows } = await client.query(`select i.id,i.produto_id,i.quantidade::text,i.posicao_prateleira,
        i.quantidade_retida::text,i.quantidade_retrabalho::text
        from public.itens_ordem_servico i join public.ordens_servico o on o.id=i.ordem_servico_id and o.tenant_id=i.tenant_id
        join public.clientes c on c.id=o.cliente_id and c.tenant_id=o.tenant_id
        where ${scopeSql} and o.id=$3::uuid and ($4::uuid is null or i.id>$4::uuid)
        order by i.id limit 101`, [tenantId, area, orderId, after]);
      const items = rows.slice(0, 100);
      return { items, next: rows.length > 100 ? items.at(-1).id : null };
    }, true);
  }
  async function stages(input) {
    keys(input, [...common, "orderId", "afterId"]);
    const orderId = id(input.orderId), after = optionalId(input.afterId);
    return scoped(input, [...orderTables, "public.historico_producao"], async ({ client, tenantId, area }) => {
      const { rows } = await client.query(`select h.id,h.ordem_servico_id,h.etapa_anterior,h.etapa_nova,h.created_at
        from public.historico_producao h join public.ordens_servico o on o.id=h.ordem_servico_id and o.tenant_id=h.tenant_id
        join public.clientes c on c.id=o.cliente_id and c.tenant_id=o.tenant_id
        where ${scopeSql} and o.id=$3::uuid and ($4::uuid is null or h.id>$4::uuid)
        order by h.id limit 101`, [tenantId, area, orderId, after]);
      const items = rows.slice(0, 100);
      return { items, next: rows.length > 100 ? items.at(-1).id : null };
    }, true);
  }
  async function guardAdvance(client) {
    const { rows: [s] } = await client.query(`select exists (select 1 from pg_roles r
      where r.rolname='anjolav_production_owner' and not r.rolcanlogin and not r.rolsuper and not r.rolbypassrls
        and not r.rolcreatedb and not r.rolcreaterole and not r.rolreplication
        and not exists (select 1 from pg_auth_members m where m.roleid=r.oid or m.member=r.oid)
        and not exists (select 1 from pg_class c where c.relowner=r.oid and c.relkind in ('r','p','v','m','f'))) as owner_ok,
      coalesce((select p.prosecdef and pg_get_userbyid(p.proowner)='anjolav_production_owner'
        and md5(pg_get_functiondef(p.oid))='bbd54a4eb62a8bb117390ee4a6b7c4b2'
        and has_function_privilege('anjolav_api',p.oid,'EXECUTE')
        and not exists (select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
          where a.grantee=0 and a.privilege_type='EXECUTE')
        from pg_proc p where p.oid=to_regprocedure('public.processar_fila_producao(jsonb,text,text,uuid,text,text,date,text)')),false) as function_ok`);
    if (s?.owner_ok !== true || s.function_ok !== true) throw unavailable();
  }
  async function advance(input) {
    keys(input, [...common, "orderIds", "expectedStage", "nextStage", "resource", "idempotencyKey"]);
    if (!Array.isArray(input.orderIds) || input.orderIds.length < 1 || input.orderIds.length > 30) throw bad();
    const ids = input.orderIds.map(id).sort();
    if (new Set(ids).size !== ids.length) throw bad();
    const index = STAGES.indexOf(input.expectedStage), resource = text(input.resource, 120);
    if (index < 0 || index >= STAGES.length - 1 || STAGES[index + 1] !== input.nextStage ||
        (['lavagem', 'secagem'].includes(input.nextStage) && !resource) ||
        typeof input.idempotencyKey !== "string" || !KEY.test(input.idempotencyKey)) throw bad();
    return scoped(input, orderTables, async (ctx) => {
      await guardAdvance(ctx.client);
      const before = await lockedOrders(ctx, ids);
      if (before.some((o) => o.status !== input.expectedStage)) throw conflict();
      const commands = ids.map((orderId) => ({ id: orderId, dados_formulario: {}, itens: [] }));
      const { rows: [row] } = await ctx.client.query(`select public.processar_fila_producao($1::jsonb,$2::text,$3::text,
        null::uuid,$4::text,null::text,null::date,$5::text) as result`,
      [JSON.stringify(commands), input.expectedStage, input.nextStage, resource, input.idempotencyKey]);
      // Never acknowledge a replay whose full payload was not independently compared.
      if (!row?.result || row.result.idempotent !== false || row.result.orderCount !== ids.length) throw conflict();
      const after = await lockedOrders(ctx, ids);
      if (after.some((o) => o.status !== input.nextStage)) throw unavailable();
      return row.result;
    });
  }
  async function position(input) {
    keys(input, [...common, "orderId", "itemId", "position"]);
    const orderId = id(input.orderId), itemId = id(input.itemId), position = text(input.position, 100);
    if (!("position" in input)) throw bad();
    return scoped(input, [...orderTables, "public.itens_ordem_servico"], async (ctx) => {
      const [order] = await lockedOrders(ctx, [orderId]);
      if (["cancelada", "entregue"].includes(order.status)) throw conflict();
      const { rows: [check] } = await ctx.client.query(`select coalesce((select not p.prosecdef
        and has_function_privilege('anjolav_api',p.oid,'EXECUTE') from pg_proc p
        where p.oid=to_regprocedure('public.registrar_posicao_item_rol(uuid,text)')),false) as invoker`);
      if (check?.invoker !== true) throw unavailable();
      const { rows: items } = await ctx.client.query(`select id from public.itens_ordem_servico
        where id=$1::uuid and ordem_servico_id=$2::uuid and tenant_id=$3::uuid
          and tenant_id=private.current_tenant_id() for update`, [itemId, orderId, ctx.tenantId]);
      if (items.length !== 1) throw missing();
      const { rows: [result] } = await ctx.client.query("select public.registrar_posicao_item_rol($1::uuid,$2::text) as result", [itemId, position]);
      if (result?.result?.orderId !== orderId) throw unavailable();
      await lockedOrders(ctx, [orderId]);
      const { rows: [updated] } = await ctx.client.query(`select posicao_prateleira from public.itens_ordem_servico
        where id=$1::uuid and ordem_servico_id=$2::uuid and tenant_id=$3::uuid`, [itemId, orderId, ctx.tenantId]);
      if (!updated || updated.posicao_prateleira !== position) throw unavailable();
      return result.result;
    });
  }
  return Object.freeze({ orders, items, batches, stages, advance, position });
}
