import { ApiError } from "./auth-service.mjs";
import { createHash } from "node:crypto";

// This module uses fixed SQL and the existing transaction established by auth.
// None of these checks grants access or releases a function from quarantine.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9:._-]{8,180}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const failure = () => new ApiError(400, "invalid_request", "Parâmetros do PDV inválidos.");
const forbidden = () => new ApiError(403, "pdv_forbidden", "Operação não autorizada nesta empresa e área.");
const unavailable = () => new ApiError(503, "pdv_security_unavailable", "Segurança do PDV indisponível.");
const missing = () => new ApiError(404, "pdv_record_not_found", "Registro indisponível.");
const object = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
function keys(x, allowed) { if (!object(x) || Object.keys(x).some((k) => !allowed.includes(k))) throw failure(); }
function id(x) { if (typeof x !== "string" || !UUID.test(x)) throw failure(); return x.toLowerCase(); }
function optionalId(x) { return x == null || x === "" ? null : id(x); }
function text(x, max, optional = false) {
  if (optional && (x == null || x === "")) return null;
  if (typeof x !== "string" || x.includes("\0") || x.trim().length > max || (!optional && !x.trim())) throw failure();
  return x.trim() || null;
}
function date(x, optional = false) {
  if (optional && (x == null || x === "")) return null;
  if (typeof x !== "string" || !DATE.test(x)) throw failure();
  const d = new Date(`${x}T00:00:00Z`);
  if (!Number.isFinite(d.valueOf()) || d.toISOString().slice(0, 10) !== x) throw failure();
  return x;
}
function money(x, allowZero = true) {
  if (typeof x !== "number" || !Number.isFinite(x) || x < 0 || (!allowZero && x === 0) || x > 9999999.99 ||
      Math.abs(x * 100 - Math.round(x * 100)) > 1e-6) throw failure();
  return x;
}
function payment(x, requireAmount = true) {
  keys(x, ["method", "amount", "amountReceived", "installments", "brand", "nsu", "authorizationCode"]);
  if (!["DINHEIRO", "PIX", "CARTAO_CREDITO", "CARTAO_DEBITO"].includes(x.method)) throw failure();
  const amount = x.amount == null && !requireAmount ? null : money(x.amount, false);
  const installments = x.installments ?? 1;
  if (!Number.isInteger(installments) || installments < 1 || installments > 24 ||
      (x.method !== "CARTAO_CREDITO" && installments !== 1)) throw failure();
  const received = x.method === "DINHEIRO" ? money(x.amountReceived, false) : null;
  if (received !== null && amount !== null && received < amount) throw failure();
  const brand = text(x.brand, 50, true)?.toUpperCase() ?? null;
  if (x.method.startsWith("CARTAO_") && brand && !["VISA", "MASTERCARD", "ELO", "AMEX", "HIPERCARD", "OUTRA"].includes(brand)) throw failure();
  return { metodo: x.method, valor: amount, valor_recebido: received, parcelas: installments,
    bandeira: x.method.startsWith("CARTAO_") ? (brand ?? "OUTRA") : null,
    nsu: x.method.startsWith("CARTAO_") ? (text(x.nsu, 100, true) ?? "NAO_INFORMADO") : null,
    codigo_autorizacao: text(x.authorizationCode, 100, true) };
}
function paymentList(x, required = false) {
  if (x == null && !required) return null;
  if (Array.isArray(x)) {
    if (x.length < 2 || x.length > 4) throw failure();
    return x.map((p) => payment(p));
  }
  return payment(x, required);
}
function saleInput(x) {
  keys(x, ["accessToken", "tenantId", "area", "clientId", "cashRegisterId", "deliveryDate", "urgent",
    "urgencyPercentage", "discountAmount", "driverId", "vehicleId", "items", "payment", "idempotencyKey",
    "intakeDate", "notes", "receiptMode", "deliveryMode", "addressSnapshot", "deliveryFee", "capacityOverride"]);
  const clientId = id(x.clientId), cashRegisterId = optionalId(x.cashRegisterId);
  if (typeof x.urgent !== "boolean" || (x.capacityOverride !== undefined && typeof x.capacityOverride !== "boolean")) throw failure();
  const urgency = money(x.urgencyPercentage), discount = money(x.discountAmount), fee = money(x.deliveryFee ?? 0);
  if (urgency > 100 || (!x.urgent && urgency !== 0) || (typeof x.idempotencyKey !== "string" || !KEY.test(x.idempotencyKey))) throw failure();
  if (!Array.isArray(x.items) || x.items.length < 1 || x.items.length > 200) throw failure();
  const items = x.items.map((item) => {
    keys(item, ["produto_id", "quantidade", "cor_item", "marca_item", "avarias", "posicao_prateleira", "observacoes"]);
    if (typeof item.quantidade !== "number" || !Number.isFinite(item.quantidade) || item.quantidade <= 0 || item.quantidade > 999) throw failure();
    return { produto_id: id(item.produto_id), quantidade: item.quantidade,
      cor_item: text(item.cor_item, 100, true), marca_item: text(item.marca_item, 100, true),
      avarias: text(item.avarias, 1000, true), posicao_prateleira: text(item.posicao_prateleira, 100, true),
      observacoes: text(item.observacoes, 1000, true) };
  });
  const paid = paymentList(x.payment);
  if (paid && !cashRegisterId) throw failure();
  const receiptMode = x.receiptMode ?? "balcao", deliveryMode = x.deliveryMode ?? "balcao";
  if (!["balcao", "coleta"].includes(receiptMode) || !["balcao", "entrega"].includes(deliveryMode) ||
      (deliveryMode !== "entrega" && fee !== 0)) throw failure();
  const address = x.addressSnapshot ?? {};
  const limits = { cep: 20, logradouro: 200, numero: 30, complemento: 120, bairro: 120, cidade: 120, uf: 2, pais: 80 };
  keys(address, [...Object.keys(limits), "latitude", "longitude"]);
  const snapshot = {};
  for (const [name, max] of Object.entries(limits)) {
    const value = text(address[name], max, true);
    if (value !== null) snapshot[name] = name === "uf" ? value.toUpperCase() : value;
  }
  for (const [name, limit] of [["latitude", 90], ["longitude", 180]]) {
    if (address[name] == null || address[name] === "") continue;
    const value = Number(address[name]);
    if (!Number.isFinite(value) || Math.abs(value) > limit) throw failure();
    snapshot[name] = value;
  }
  if ((receiptMode === "coleta" || deliveryMode === "entrega") && (!snapshot.logradouro || !snapshot.cidade || !snapshot.uf)) throw failure();
  return { clientId, cashRegisterId, deliveryDate: date(x.deliveryDate), urgent: x.urgent, urgency, discount,
    driverId: optionalId(x.driverId), vehicleId: optionalId(x.vehicleId), items, paid, key: x.idempotencyKey,
    intakeDate: date(x.intakeDate, true), notes: text(x.notes, 500, true), receiptMode, deliveryMode,
    snapshot, fee, override: x.capacityOverride === true };
}

// Context definitions were isolated by the earlier ACL laboratory stage.
const CONTEXT = Object.freeze([
  ["private.admin_mfa_satisfied(uuid)", "f8fd89367a9850a6951b349b1b176fec", true],
  ["private.can_access_area(text)", "51c2b66924596bef78f881cd6e087172", true],
  ["private.current_tenant_id()", "b89b7ae3e805d8a0df19c4c75f60c2de", true],
  ["private.has_any_module_access(text[])", "1e7e54e6e31d05ea1bb45e9c07049cfd", true],
  ["private.is_platform_admin(uuid)", "c342b17acbeee019a82eab52ee2113ac", true],
  ["private.is_tenant_admin(uuid)", "355147c5fbf91d77052861b9e5475205", true],
  ["private.is_tenant_admin_member(uuid)", "5b959d6ce6e39324ae99f8678c459690", true],
  ["private.is_tenant_member(uuid)", "e6b02d9842d265883fe3f83861f958fb", true],
  ["public.get_my_security_context()", "31fc39d704cc5500b588bf0938cd6449", true],
  ["public.get_my_tenant_context()", "cf2e223366c016935f808a534e179799", true],
  ["auth.uid()", "ea3b41bf29e2ad573067939329aa088e", false],
  ["auth.jwt()", "20054548ba2003f61a6bcb472175700b", false],
  ["private.current_authenticator_assurance_level()", "ac079341245725b781cce356ddff0fe9", false],
]);
export async function guardContext(client) {
  const { rows: [s] } = await client.query(`select exists (
      select 1 from pg_roles r where r.rolname='anjolav_context_owner' and not r.rolcanlogin
        and not r.rolsuper and not r.rolbypassrls and not r.rolcreaterole and not r.rolcreatedb and not r.rolreplication
        and not exists (select 1 from pg_auth_members m where m.roleid=r.oid or m.member=r.oid)
        and not exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
          where c.relowner=r.oid and c.relkind in ('r','p','v','m','f')
            and n.nspname in ('public','private','auth','app_auth','storage'))) as owner_ok,
    (select count(*) from unnest($1::text[],$2::text[],$3::boolean[]) e(signature,digest,definer)
      left join pg_proc p on p.oid=to_regprocedure(e.signature)
      where p.oid is null or p.prosecdef is distinct from e.definer
        or md5(pg_get_functiondef(p.oid)) is distinct from e.digest
        or (e.definer and pg_get_userbyid(p.proowner) is distinct from 'anjolav_context_owner')
        or exists (select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
          where a.grantee=0 and a.privilege_type='EXECUTE')) as bad`,
    [CONTEXT.map((x) => x[0]), CONTEXT.map((x) => x[1]), CONTEXT.map((x) => x[2])]);
  if (s?.owner_ok !== true || s.bad !== "0") throw unavailable();
}

// Hashes from the local read-only origin inventory, with search_path=pg_catalog.
// Exact bodies/owner/EXECUTE are necessary checks, not proof of safe dependencies.
const DEFINERS = Object.freeze({
  create: [
    ["public.criar_pedido_atendimento_v2(uuid,uuid,date,boolean,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text,date,text,text,text,jsonb,numeric,boolean)", "16015f7da69bace3ad8ee2625ce4b9ae"],
    ["public.criar_venda_pdv_com_taxa(uuid,uuid,date,boolean,numeric,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text)", "2d01ded68a5cc4e0d38290323ac4c495"],
    ["public.registrar_pagamento_pdv(uuid,uuid,text,numeric,numeric,integer,text,text,text,text,text,uuid)", "4db725fe108e77452d80e1c2e18fd802"],
    ["private.pdv_actor_allowed(uuid,uuid,text,text[])", "d3a96eeda8c4a8d5e02e1087e1e64a58"],
    ["public.registrar_pagamentos_pdv_lote(uuid,uuid,text,jsonb,text,uuid)", "aa9b77fad20000a0486579c70695c1a9"],
  ],
  payment: [
    ["public.registrar_pagamento_pdv(uuid,uuid,text,numeric,numeric,integer,text,text,text,text,text,uuid)", "4db725fe108e77452d80e1c2e18fd802"],
    ["private.pdv_actor_allowed(uuid,uuid,text,text[])", "d3a96eeda8c4a8d5e02e1087e1e64a58"],
  ],
  batch: [
    ["public.registrar_pagamentos_pdv_lote(uuid,uuid,text,jsonb,text,uuid)", "aa9b77fad20000a0486579c70695c1a9"],
    ["public.registrar_pagamento_pdv(uuid,uuid,text,numeric,numeric,integer,text,text,text,text,text,uuid)", "4db725fe108e77452d80e1c2e18fd802"],
    ["private.pdv_actor_allowed(uuid,uuid,text,text[])", "d3a96eeda8c4a8d5e02e1087e1e64a58"],
  ],
  close: [["public.dar_baixa_rol_pdv(uuid)", "832104681a90c872b6f1a3e68c334c14"]],
});

async function guardDefiners(client, operation) {
  // Search path is necessary for reproducible pg_get_functiondef hashes.
  await client.query("set local search_path = pg_catalog");
  const { rows: [owner] } = await client.query(`select exists (
    select 1 from pg_roles r where r.rolname='anjolav_pdv_owner' and not r.rolcanlogin and not r.rolsuper
      and not r.rolbypassrls and not r.rolcreatedb and not r.rolcreaterole and not r.rolreplication
      and not exists (select 1 from pg_auth_members m where m.roleid=r.oid or m.member=r.oid)
      and not exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where c.relowner=r.oid and c.relkind in ('r','p','v','m','f')
          and n.nspname in ('public','private','auth','app_auth','storage'))) as safe`);
  if (owner?.safe !== true) throw unavailable();
  for (const [signature, digest] of DEFINERS[operation]) {
    const { rows: [f] } = await client.query(`select p.prosecdef, pg_get_userbyid(p.proowner) as owner,
      md5(pg_get_functiondef(p.oid)) as digest,
      has_function_privilege('anjolav_api',p.oid,'EXECUTE') as api_execute,
      exists (select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
        where a.grantee=0 and a.privilege_type='EXECUTE') as public_execute
      from pg_proc p where p.oid=to_regprocedure($1)`, [signature]);
    if (!f || f.prosecdef !== true || f.owner !== "anjolav_pdv_owner" || f.digest !== digest || f.public_execute !== false) throw unavailable();
    // Only the entry point needs to be callable by the API; internal dependencies run as their owner.
    if (signature === DEFINERS[operation][0][0] && f.api_execute !== true) throw unavailable();
  }
}

// Experimental route only; legacy guards stay pinned to the established contract.
const DOMESTIC_DEFINERS = Object.freeze({
  payment: [
    ["public.registrar_pagamento_pdv(uuid,uuid,text,numeric,numeric,integer,text,text,text,text,text,uuid)", "32a1ae9fb3051c65114deb0af39558d5"],
    ["private.pdv_actor_allowed(uuid,uuid,text,text[])", "d3a96eeda8c4a8d5e02e1087e1e64a58"],
  ],
  batch: [
    ["public.registrar_pagamentos_pdv_lote(uuid,uuid,text,jsonb,text,uuid)", "ef948cc1e37dd252e0ddaee19926da95"],
    ["public.registrar_pagamento_pdv(uuid,uuid,text,numeric,numeric,integer,text,text,text,text,text,uuid)", "32a1ae9fb3051c65114deb0af39558d5"],
    ["private.pdv_actor_allowed(uuid,uuid,text,text[])", "d3a96eeda8c4a8d5e02e1087e1e64a58"],
  ],
});

async function guardDomesticDefiners(client, operation) {
  // Search path is necessary for reproducible pg_get_functiondef hashes.
  await client.query("set local search_path = pg_catalog");
  const { rows: [owner] } = await client.query(`select exists (
    select 1 from pg_roles r where r.rolname=$1 and not r.rolcanlogin and not r.rolsuper
      and not r.rolbypassrls and not r.rolcreatedb and not r.rolcreaterole and not r.rolreplication
      and not exists (select 1 from pg_auth_members m where m.roleid=r.oid or m.member=r.oid)
      and not exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where c.relowner=r.oid and c.relkind in ('r','p','v','m','f')
          and n.nspname in ('public','private','auth','app_auth','storage'))
      and not exists (select 1 from pg_namespace n where n.nspname in ('public','private','auth') and has_schema_privilege(r.oid,n.oid,'CREATE'))) as safe`,
    ['anjolav_pdv_owner']);
  if (owner?.safe !== true) throw unavailable();
  for (const [signature, digest] of DOMESTIC_DEFINERS[operation]) {
    const { rows: [f] } = await client.query(`select p.prosecdef, pg_get_userbyid(p.proowner) as owner,
      md5(pg_get_functiondef(p.oid)) as digest,
      has_function_privilege('anjolav_api',p.oid,'EXECUTE') as api_execute,
      exists (select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
        where a.grantee=0 and a.privilege_type='EXECUTE') as public_execute
      from pg_proc p where p.oid=to_regprocedure($1)`, [signature]);
    const expectedOwner = signature.startsWith("private.pdv_actor_allowed(") ? "anjolav_context_owner" : "anjolav_pdv_owner";
    if (!f || f.prosecdef !== true || f.owner !== expectedOwner || f.digest !== digest || f.public_execute !== false) throw unavailable();
    // Only the entry point needs to be callable by the API; internal dependencies run as their owner.
    if (signature === DOMESTIC_DEFINERS[operation][0][0] && f.api_execute !== true) throw unavailable();
  }
}


function scope(input) {
  if (!object(input) || typeof input.accessToken !== "string" || !input.accessToken) throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
  const tenantId = id(input.tenantId);
  if (!["industrial", "residencial"].includes(input.area)) throw failure();
  return { tenantId, area: input.area };
}

const DOMESTIC_CREATE = "private.criar_rol_domestico(uuid,uuid,date,date,boolean,numeric,numeric,text,jsonb,text)";

async function createDomestic(client, tenantId, sale) {
  // Pin the installed ROL function under scoped()'s catalog-only search path.
  const { rows: [guard] } = await client.query(`select p.prosecdef
    and o.rolname='anjolav_domestic_rol_owner'
    and not (o.rolcanlogin or o.rolsuper or o.rolbypassrls or o.rolcreaterole or o.rolcreatedb or o.rolreplication)
    and not exists (select 1 from pg_auth_members m where m.roleid=o.oid or m.member=o.oid)
    and not exists (select 1 from pg_class c where c.relowner=o.oid)
    and not exists (select 1 from pg_namespace n where n.nspname in ('private','public','auth')
      and has_schema_privilege(o.oid,n.oid,'CREATE'))
    and md5(pg_get_functiondef(p.oid))=$2
    and has_function_privilege(current_user,p.oid,'EXECUTE')
    and not exists (select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      where a.privilege_type='EXECUTE' and a.grantee not in (p.proowner,'anjolav_api'::regrole::oid)) as safe
    from pg_proc p join pg_roles o on o.oid=p.proowner where p.oid=to_regprocedure($1)`,
  [DOMESTIC_CREATE, "d823f6733dd4abe92ecd19b9501b32b8"]);
  if (guard?.safe !== true) throw unavailable();

  try {
    const { rows: [row] } = await client.query(`select private.criar_rol_domestico(
      $1::uuid,$2::uuid,$3::date,$4::date,$5::boolean,$6::numeric,$7::numeric,$8::text,$9::jsonb,$10::text) as result`,
    [tenantId, sale.clientId, sale.deliveryDate, sale.intakeDate, sale.urgent, sale.urgency, sale.discount,
      sale.notes, JSON.stringify(sale.items), sale.key]);
    if (!row?.result?.order?.id || typeof row.result.idempotent !== "boolean") throw unavailable();
    return row.result;
  } catch (error) {
    switch (error.code) {
      case "P4D01": throw missing();
      case "P4D02": throw new ApiError(409, "pdv_create_conflict", "Chave já utilizada em outro atendimento.");
      case "P4D03": throw forbidden();
      case "P4D04": throw new ApiError(422, "pdv_create_invalid", error.message);
      case "P4D05":
      case "42501": throw unavailable();
      case "40P01":
      case "40001":
      case "55P03": throw new ApiError(409, "pdv_create_retry", "Tente lançar novamente com a mesma chave.");
      default: throw error;
    }
  }
}

export function createPdvService({ authService, offlineEnabled = false, financialReadsEnabled = false, domesticReceiptEnabled = false, positionsEnabled = false, capacityReadEnabled = false }) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate é obrigatório");
  async function scoped(input, { modules, tables, readOnly = false }, action) {
    const { tenantId, area } = scope(input);
    return authService.authenticate(input.accessToken, async ({ account, client }) => {
      await client.query("set local search_path = pg_catalog");
      await guardContext(client);
      const { rows: [s] } = await client.query(`select current_user='anjolav_api' as api,
        (current_database()='anjolav_dev_proprio' or current_database() ~ '^anjolav_acl_clone_[a-z0-9_]+$') as dev_database,
        auth.uid()=$1::uuid as actor, private.current_tenant_id()=$2::uuid as tenant,
        private.has_any_module_access($3::text[]) as module, private.can_access_area($4::text) as area,
        coalesce((select bool_and(coalesce(row_security_active(to_regclass(t)),false)) from unnest($5::text[]) t),false) as rls`,
      [account.id, tenantId, modules, area, tables]);
      if (s?.api !== true || s?.dev_database !== true || s?.rls !== true) throw unavailable();
      if (s.actor !== true || s.tenant !== true || s.module !== true || s.area !== true) throw forbidden();
      return action({ client, account, tenantId, area });
    }, { readOnly });
  }
  async function order(ctx, orderId) {
    const { rows } = await ctx.client.query(`select o.id,o.status,o.condicao_pagamento from public.ordens_servico o
      join public.clientes c on c.id=o.cliente_id and c.tenant_id=o.tenant_id
      where o.id=$1::uuid and o.tenant_id=$2::uuid and o.tenant_id=private.current_tenant_id()
      and (($3='industrial' and o.origem='industrial' and c.classificacao='industrial')
        or ($3='residencial' and o.origem in ('residencial','loja') and c.classificacao in ('residencial','domestico')))
      and private.can_access_area(c.classificacao)`, [orderId, ctx.tenantId, ctx.area]);
    if (rows.length !== 1) throw missing();
    return rows[0];
  }
  async function cash(ctx, cashId) {
    const { rows } = await ctx.client.query(`select id,status from public.caixas where id=$1::uuid and tenant_id=$2::uuid
      and tenant_id=private.current_tenant_id()`, [cashId, ctx.tenantId]);
    if (rows.length !== 1 || rows[0].status !== "ABERTO") throw missing();
  }
  const orderTables = ["public.ordens_servico", "public.clientes"];
  async function guardLedger(client) {
    const { rows: [check] } = await client.query(`select
      c.relrowsecurity and c.relforcerowsecurity and not pg_has_role(current_user,c.relowner,'MEMBER')
      and c.relkind='r' and not has_schema_privilege(current_user,'private','CREATE')
      and not has_table_privilege(current_user,c.oid,'DELETE')
      and not has_table_privilege(current_user,c.oid,'TRUNCATE')
      and not has_any_column_privilege(current_user,c.oid,'UPDATE')
      and (select bool_and(has_column_privilege(current_user,c.oid,n,'SELECT') and has_column_privilege(current_user,c.oid,n,'INSERT'))
        from unnest(array['idempotency_key','tenant_id','actor_id','area','fingerprint','result']::text[]) n) as safe
      from pg_class c where c.oid=to_regclass('private.pdv_offline_operations')`);
    if (check?.safe !== true) throw unavailable();
  }
  async function offlineReady(input) {
    keys(input, ["accessToken", "tenantId", "area", "expectedActorId"]);
    if (!offlineEnabled) throw new ApiError(503, "pdv_offline_unavailable", "Fila PDV indisponível.");
    const expectedActorId = id(input.expectedActorId);
    return scoped(input, { modules: ["caixa"], tables: [...orderTables, "public.produtos", "private.pdv_offline_operations"], readOnly: true }, async (ctx) => {
      if (ctx.account.id !== expectedActorId) throw forbidden();
      await guardDefiners(ctx.client, "create");
      await guardLedger(ctx.client);
      return { ready: true };
    });
  }
  async function openCashRegisters(input) {
    keys(input, ["accessToken", "tenantId", "area"]);
    return scoped(input, { modules: ["caixa"], tables: ["public.caixas"], readOnly: true }, async ({ client, account, tenantId, area }) => {
      // Caixas são compartilhados por empresa no fluxo existente. A área é
      // autorizada para a sessão, não atribuída artificialmente ao caixa.
      const { rows } = await client.query(`select c.id,c.identificador_caixa,c.data_abertura
        from public.caixas c
        where row_security_active(to_regclass('public.caixas'))
          and auth.uid()=$2::uuid and c.tenant_id=$1::uuid
          and c.tenant_id=private.current_tenant_id() and c.status='ABERTO'
          and private.has_any_module_access($3::text[]) and private.can_access_area($4::text)
        order by c.identificador_caixa, c.id limit 101`, [tenantId, account.id, ["caixa"], area]);
      if (rows.length > 100) throw new ApiError(503, "pdv_cash_list_too_large", "Há caixas demais para seleção; contate o administrador DEV.");
      return { items: rows };
    });
  }
  async function search(input) {
    keys(input, ["accessToken", "tenantId", "area", "term", "status", "dateFrom", "dateTo", "cursor"]);
    const term = text(input.term, 120, true) ?? "";
    const status = text(input.status, 40, true);
    const from = date(input.dateFrom, true), to = date(input.dateTo, true);
    if (from && to && from > to) throw failure();
    if (term.length < 2 && !status && !from && !to) throw failure();
    let cursorTime = null, cursorId = null;
    if (input.cursor != null) {
      keys(input.cursor, ["createdAt", "id"]);
      cursorTime = text(input.cursor.createdAt, 40); cursorId = id(input.cursor.id);
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(cursorTime) || !Number.isFinite(Date.parse(cursorTime))) throw failure();
    }
    return scoped(input, { modules: ["caixa", "ordens"], tables: orderTables, readOnly: true }, async ({ client, tenantId, area }) => {
      const { rows } = await client.query(`select o.id,o.numero,to_char(o.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_at,o.status,o.status_logistica,o.entrega_modalidade,
        o.data_retirada,o.data_previsao_entrega,o.data_entrega,o.valor_total::text,o.valor_pago::text,
        o.status_pagamento,o.condicao_pagamento,o.origem,
        jsonb_build_object('id',c.id,'razao_social',c.razao_social,'nome_fantasia',c.nome_fantasia,'telefone',c.telefone) as cliente
        from public.ordens_servico o join public.clientes c on c.id=o.cliente_id and c.tenant_id=o.tenant_id
        where o.tenant_id=$1::uuid and o.tenant_id=private.current_tenant_id()
          and (($2='industrial' and o.origem='industrial' and c.classificacao='industrial')
            or ($2='residencial' and o.origem in ('residencial','loja') and c.classificacao in ('residencial','domestico')))
          and private.can_access_area(c.classificacao)
          and ($3='' or strpos(lower(o.numero),lower($3))>0 or strpos(lower(c.razao_social),lower($3))>0
            or strpos(lower(coalesce(c.nome_fantasia,'')),lower($3))>0)
          and ($4::text is null or o.status=$4) and ($5::date is null or o.data_retirada >= $5::date)
          and ($6::date is null or o.data_retirada <= $6::date)
          and ($7::timestamptz is null or (o.created_at,o.id)<($7::timestamptz,$8::uuid))
        order by o.created_at desc,o.id desc limit 31`, [tenantId, area, term, status, from, to, cursorTime, cursorId]);
      const items = rows.slice(0, 30), last = items.at(-1);
      return { items, next: rows.length > 30 ? { createdAt: last.created_at, id: last.id } : null };
    });
  }
  async function items(input) {
    keys(input, ["accessToken", "tenantId", "area", "orderId", "afterId"]);
    const orderId = id(input.orderId), afterId = optionalId(input.afterId);
    return scoped(input, { modules: ["caixa", "ordens"], tables: [...orderTables, "public.itens_ordem_servico", "public.produtos"], readOnly: true }, async (ctx) => {
      await order(ctx, orderId);
      const { rows } = await ctx.client.query(`select i.id,i.produto_id,i.quantidade::text,i.quantidade_aprovada::text,
        i.quantidade_retida::text,i.quantidade_retrabalho::text,i.quantidade_entregue::text,i.preco_unitario::text,
        i.subtotal::text,i.cor_item,i.marca_item,i.avarias,i.observacoes,i.posicao_prateleira,
        case when p.id is null then null else jsonb_build_object('nome',p.nome,'codigo',p.codigo,'unidade',p.unidade) end as produto
        from public.itens_ordem_servico i
        join public.ordens_servico o on o.id=i.ordem_servico_id and o.tenant_id=i.tenant_id
        join public.clientes c on c.id=o.cliente_id and c.tenant_id=o.tenant_id
        left join public.produtos p on p.id=i.produto_id and p.tenant_id=i.tenant_id
        where i.tenant_id=$1::uuid and i.tenant_id=private.current_tenant_id() and i.ordem_servico_id=$2::uuid
          and (($4='industrial' and o.origem='industrial' and c.classificacao='industrial')
            or ($4='residencial' and o.origem in ('residencial','loja') and c.classificacao in ('residencial','domestico')))
          and private.can_access_area(c.classificacao)
          and ($3::uuid is null or i.id>$3::uuid) order by i.id limit 101`, [ctx.tenantId, orderId, afterId, ctx.area]);
      const list = rows.slice(0, 100);
      return { items: list, next: rows.length > 100 ? list.at(-1).id : null };
    });
  }
  async function create(input, durable = false, expectedActorId = null) {
    if (durable && !offlineEnabled) throw new ApiError(503, "pdv_offline_unavailable", "Fila PDV indisponível.");
    const sale = saleInput(input);
    if (durable && (sale.cashRegisterId || sale.paid || sale.override)) throw failure();
    if (!durable && input.area === "residencial") {
      if (sale.paid || sale.driverId || sale.vehicleId || sale.override || sale.receiptMode !== "balcao" || sale.deliveryMode !== "balcao") {
        throw new ApiError(422, "pdv_create_unsupported", "A criação doméstica está disponível para atendimento de balcão com pagamento na retirada.");
      }
      // A selected shared register is immaterial when the order has no payment.
      return scoped(input, { modules: ["caixa"], tables: orderTables },
        ({ client, tenantId }) => createDomestic(client, tenantId, sale));
    }
    // The origin function does not lock/validate tenant ownership of these
    // references itself. Keep them closed until composite FKs are reconciled.
    if (sale.driverId || sale.vehicleId) throw new ApiError(503, "pdv_reference_unavailable", "Motorista e veículo ainda indisponíveis no PDV migrado.");
    const tables = [...orderTables, "public.produtos", ...(sale.cashRegisterId ? ["public.caixas"] : []), ...(durable ? ["private.pdv_offline_operations"] : [])];
    return scoped(input, { modules: ["caixa"], tables }, async (ctx) => {
      await guardDefiners(ctx.client, "create");
      let fingerprint;
      if (durable) {
        if (ctx.account.id !== expectedActorId) throw forbidden();
        await guardLedger(ctx.client);
        // saleInput builds every field and item in a fixed order. Hash the full
        // normalized operation, actor and scope; never trust a client digest.
        fingerprint = createHash("sha256").update(JSON.stringify([1, ctx.tenantId, ctx.area, ctx.account.id, sale])).digest("hex");
        // One lock across scopes prevents concurrent requests for the same key.
        await ctx.client.query("select pg_advisory_xact_lock(hashtextextended($1::text, 0))", [sale.key]);
        const { rows: existing } = await ctx.client.query(`select fingerprint, result from private.pdv_offline_operations
          where idempotency_key=$1 and tenant_id=$2::uuid and actor_id=$3::uuid and area=$4`,
        [sale.key, ctx.tenantId, ctx.account.id, ctx.area]);
        if (existing.length > 1) throw unavailable();
        if (existing.length === 1) {
          if (existing[0].fingerprint !== fingerprint) throw new ApiError(409, "pdv_offline_conflict", "Chave já utilizada com outros dados.");
          if (!existing[0].result?.order?.id) throw unavailable();
          await order(ctx, id(existing[0].result.order.id));
          return { ...existing[0].result, reconciled: true };
        }
      }
      const { rows } = await ctx.client.query(`select id from public.clientes where id=$1::uuid and tenant_id=$2::uuid
        and tenant_id=private.current_tenant_id() and ativo and private.can_access_area(classificacao)
        and (($3='industrial' and classificacao='industrial') or ($3='residencial' and classificacao in ('residencial','domestico')))`,
      [sale.clientId, ctx.tenantId, ctx.area]);
      if (rows.length !== 1) throw missing();
      if (sale.cashRegisterId) await cash(ctx, sale.cashRegisterId);
      const { rows: [result] } = await ctx.client.query(`select public.criar_pedido_atendimento_v2(
        $1::uuid,$2::uuid,$3::date,$4::boolean,$5::numeric,$6::numeric,$7::uuid,$8::uuid,
        $9::jsonb,$10::jsonb,$11::uuid,$12::text,$13::date,$14::text,$15::text,$16::text,$17::jsonb,$18::numeric,$19::boolean) as result`,
      [sale.clientId, sale.cashRegisterId, sale.deliveryDate, sale.urgent, sale.urgency, sale.discount, sale.driverId,
        sale.vehicleId, JSON.stringify(sale.items), sale.paid === null ? null : JSON.stringify(sale.paid), ctx.account.id,
        sale.key, sale.intakeDate, sale.notes, sale.receiptMode, sale.deliveryMode, JSON.stringify(sale.snapshot), sale.fee, sale.override]);
      if (!result?.result?.order?.id) throw unavailable();
      // The legacy fingerprint omits intake/address/notes. Do not claim a
      // repeated key represents the same complete request until fixed in DB.
      if (result.result.idempotent === true) throw new ApiError(409, "pdv_replay_review", "Chave já utilizada; consulte o ROL antes de repetir.");
      await order(ctx, id(result.result.order.id));
      if (durable) {
        await ctx.client.query(`insert into private.pdv_offline_operations
          (idempotency_key, tenant_id, actor_id, area, fingerprint, result)
          values ($1,$2::uuid,$3::uuid,$4,$5,$6::jsonb)`,
        [sale.key, ctx.tenantId, ctx.account.id, ctx.area, fingerprint, JSON.stringify(result.result)]);
        return { ...result.result, reconciled: false };
      }
      return result.result;
    });
  }
  async function receive(input) {
    keys(input, ["accessToken", "tenantId", "area", "orderId", "cashRegisterId", "moment", "payment", "idempotencyKey"]);
    const orderId = id(input.orderId), cashId = id(input.cashRegisterId);
    if (!["ENTRADA", "RETIRADA"].includes(input.moment) || (typeof input.idempotencyKey !== "string" || !KEY.test(input.idempotencyKey))) throw failure();
    const paid = paymentList(input.payment, true), batch = Array.isArray(paid);
    return scoped(input, { modules: ["caixa"], tables: [...orderTables, "public.caixas"] }, async (ctx) => {
      await guardDefiners(ctx.client, batch ? "batch" : "payment");
      const target = await order(ctx, orderId); await cash(ctx, cashId);
      if (target.condicao_pagamento === "faturado" || ["cancelada", "cancelado", "entregue"].includes(target.status)) throw forbidden();
      const { rows: [result] } = batch
        ? await ctx.client.query(`select public.registrar_pagamentos_pdv_lote($1::uuid,$2::uuid,$3::text,$4::jsonb,$5::text,$6::uuid) as result`,
          [orderId, cashId, input.moment, JSON.stringify(paid), input.idempotencyKey, ctx.account.id])
        : await ctx.client.query(`select public.registrar_pagamento_pdv($1::uuid,$2::uuid,$3::text,$4::numeric,$5::numeric,
            $6::integer,$7::text,$8::text,$9::text,$10::text,$11::text,$12::uuid) as result`,
          [orderId, cashId, paid.metodo, paid.valor, paid.valor_recebido, paid.parcelas, paid.bandeira, paid.nsu,
            paid.codigo_autorizacao, input.moment, input.idempotencyKey, ctx.account.id]);
      if (!result?.result || typeof result.result !== "object") throw unavailable();
      await order(ctx, orderId);
      return result.result;
    });
  }
  async function receiveDomestic(input) {
    if (!domesticReceiptEnabled) throw new ApiError(503, "pdv_domestic_receipt_unavailable", "Recebimento doméstico experimental indisponível.");
    if (input?.area !== "residencial") throw forbidden();
    keys(input, ["accessToken", "tenantId", "area", "orderId", "cashRegisterId", "moment", "payment", "idempotencyKey"]);
    const orderId = id(input.orderId), cashId = id(input.cashRegisterId);
    if (!["ENTRADA", "RETIRADA"].includes(input.moment) || (typeof input.idempotencyKey !== "string" || !KEY.test(input.idempotencyKey))) throw failure();
    const paid = paymentList(input.payment, true), batch = Array.isArray(paid);
    return scoped(input, { modules: ["caixa"], tables: [...orderTables, "public.caixas"] }, async (ctx) => {
      await guardDomesticDefiners(ctx.client, batch ? "batch" : "payment");
      // The corrected function locks and checks the order and register, and
      // recognizes a matching replay before requiring either to remain open.
      await order(ctx, orderId);
      let rows;
      try { ({ rows } = batch
        ? await ctx.client.query(`select public.registrar_pagamentos_pdv_lote($1::uuid,$2::uuid,$3::text,$4::jsonb,$5::text,$6::uuid) as result`,
          [orderId, cashId, input.moment, JSON.stringify(paid), input.idempotencyKey, ctx.account.id])
        : await ctx.client.query(`select public.registrar_pagamento_pdv($1::uuid,$2::uuid,$3::text,$4::numeric,$5::numeric,
            $6::integer,$7::text,$8::text,$9::text,$10::text,$11::text,$12::uuid) as result`,
          [orderId, cashId, paid.metodo, paid.valor, paid.valor_recebido, paid.parcelas, paid.bandeira, paid.nsu,
            paid.codigo_autorizacao, input.moment, input.idempotencyKey, ctx.account.id]));
      } catch (error) {
        if (error.code === "P4A01") throw new ApiError(409, "pdv_payment_conflict", "Chave já utilizada com outros dados; confira o ROL e o caixa.");
        if (error.code === "P4A02") throw new ApiError(409, "pdv_payment_state", "ROL ou caixa indisponível para novo pagamento; confira antes de continuar.");
        if (error.code === "42501") throw forbidden();
        throw error;
      }
      const result = rows[0];
      const output = result?.result;
      if (!object(output) || (batch
        ? !Array.isArray(output.payments) || output.payments.length !== paid.length ||
          !output.payments.every(entry => object(entry) && typeof entry.paymentId === "string" && UUID.test(entry.paymentId)) ||
          new Set(output.payments.map(entry => entry.paymentId.toLowerCase())).size !== paid.length || !object(output.summary)
        : typeof output.paymentId !== "string" || !UUID.test(output.paymentId))) throw unavailable();
      await order(ctx, orderId);
      return output;
    });
  }
  async function close(input) {
    keys(input, ["accessToken", "tenantId", "area", "orderId"]);
    const orderId = id(input.orderId);
    return scoped(input, { modules: ["caixa"], tables: orderTables }, async (ctx) => {
      await guardDefiners(ctx.client, "close"); await order(ctx, orderId);
      const { rows: [result] } = await ctx.client.query("select public.dar_baixa_rol_pdv($1::uuid) as result", [orderId]);
      if (!result?.result?.id) throw unavailable();
      await order(ctx, orderId);
      return result.result;
    });
  }
  // Catalog operations run as the restricted API role under the caller's RLS.
  async function storagePositions(input) {
    if (!positionsEnabled) throw unavailable();
    keys(input, ["accessToken", "tenantId", "area", "action", "page", "id", "values", "expected"]);
    const action = input.action;
    if (!["list", "manage-list", "create", "update", "delete", "seed"].includes(action)) throw failure();
    const permitted = action === "list" ? ["accessToken","tenantId","area","action","page"] :
      action === "manage-list" ? ["accessToken","tenantId","area","action","page"] :
      action === "create" ? ["accessToken","tenantId","area","action","values"] :
      ["update","delete"].includes(action) ? ["accessToken","tenantId","area","action","id","expected", ...(action === "update" ? ["values"] : [])] : ["accessToken","tenantId","area","action"];
    keys(input, permitted);
    const page = input.page ?? 1;
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000) throw failure();
    const parse = value => {
      keys(value, ["tipo","codigo","nome_exibicao","ordem","ativo"]);
      if (Object.keys(value).length !== 5 || !["cabideiro","balcao","prateleira"].includes(value.tipo) ||
          typeof value.ativo !== "boolean" || !Number.isSafeInteger(value.ordem) || value.ordem < 0 || value.ordem > 2147483647) throw failure();
      return { tipo:value.tipo, codigo:text(value.codigo,80), nome_exibicao:text(value.nome_exibicao,100), ordem:value.ordem, ativo:value.ativo };
    };
    const values = ["create","update"].includes(action) ? parse(input.values) : null;
    const expected = ["update","delete"].includes(action) ? parse(input.expected) : null;
    const positionId = expected ? id(input.id) : null;
    const list = ["list","manage-list"].includes(action);
    return scoped(input, { modules: action === "list" ? ["caixa","ordens"] : ["configuracoes"], tables: ["public.pdv_posicoes_armazenamento"], readOnly:list }, async ({ client, tenantId, area }) => {
      const output = "id,tipo,codigo,nome_exibicao,ordem,ativo";
      const predicate = "tenant_id=$1::uuid and tenant_id=private.current_tenant_id() and area=$2::text and private.can_access_area($2::text)";
      if (list) {
        const { rows } = await client.query(`select ${output} from public.pdv_posicoes_armazenamento where ${predicate}
          and ($3::boolean or ativo) order by ordem,tipo,codigo,id limit 201 offset $4::integer`, [tenantId,area,action === "manage-list",(page-1)*200]);
        return { items:rows.slice(0,200), hasMore:rows.length > 200 };
      }
      // Unknown triggers/rules must be reviewed before granting write access.
      const { rows:[shape] } = await client.query(`select c.relkind='r' and current_setting('session_replication_role')='origin'
        and not exists(select 1 from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal and t.tgenabled in ('O','A') and (t.tgtype::integer & $1::integer)<>0)
        and not exists(select 1 from pg_rewrite r where r.ev_class=c.oid and r.ev_type=$2::"char" and r.ev_enabled in ('O','A')) as safe
        from pg_class c where c.oid=to_regclass('public.pdv_posicoes_armazenamento')`, [action === 'delete' ? 8 : action === 'update' ? 16 : 4, action === 'delete' ? '4' : action === 'update' ? '2' : '3']);
      if (shape?.safe !== true) throw unavailable();
      const fields = ["tipo","codigo","nome_exibicao","ordem","ativo"];
      try {
        if (action === "seed") {
          const { rows } = await client.query(`insert into public.pdv_posicoes_armazenamento (tenant_id,area,tipo,codigo,nome_exibicao,ordem)
            select $1::uuid,$2::text,v.tipo,v.codigo,v.nome,v.ordem from (
              select 'cabideiro'::text tipo,lpad(n::text,3,'0') codigo,'Cabideiro '||lpad(n::text,3,'0') nome,n ordem from generate_series(1,510) n
              union all select 'balcao',lpad(n::text,2,'0'),'Balcão '||lpad(n::text,2,'0'),1000+n from generate_series(1,21) n
              union all select 'prateleira',x.codigo,x.nome,2000+x.ordem from (values
                (1,'Vidro B5','Prateleira Vidro B5'),(2,'Vidro B6','Prateleira Vidro B6'),(3,'Vidro B7','Prateleira Vidro B7'),(4,'Vidro B8','Prateleira Vidro B8'),(5,'Vidro B9','Prateleira Vidro B9'),(6,'Parede B6','Prateleira Parede B6'),(7,'Parede B7','Prateleira Parede B7'),(8,'Parede B8','Prateleira Parede B8'),(9,'C9','Prateleira C9'),(10,'C10','Prateleira C10'),(11,'C11','Prateleira C11'),(12,'C12','Prateleira C12'),(13,'D1','Prateleira D1'),(14,'D2','Prateleira D2'),(15,'D3','Prateleira D3'),(16,'D4','Prateleira D4'),(17,'A1','Prateleira A1'),(18,'A2','Prateleira A2'),(19,'A3','Prateleira A3'),(20,'A4','Prateleira A4'),(21,'Bx Arara','Bx Arara'),(22,'Cab lado','Cab lado'),(23,'Cima mesa','Cima mesa')) x(ordem,codigo,nome)
            ) v where private.current_tenant_id()=$1::uuid and private.can_access_area($2::text) and private.has_any_module_access(array['configuracoes']::text[])
            on conflict do nothing returning id`, [tenantId,area]);
          return { count:rows.length };
        }
        const vals = values && fields.map(k => values[k]);
        let result;
        if (action === "create") {
          result = await client.query(`insert into public.pdv_posicoes_armazenamento (tenant_id,area,${fields.join(',')})
            select $1::uuid,$2::text,$3,$4,$5,$6,$7 where private.current_tenant_id()=$1::uuid and private.can_access_area($2::text)
            and private.has_any_module_access(array['configuracoes']::text[]) returning ${output}`, [tenantId,area,...vals]);
        } else {
          const checks = fields.map((k,i) => `${k} is not distinct from $${i+4}`).join(' and ');
          const params = [tenantId,area,positionId,...fields.map(k=>expected[k])];
          result = action === "delete" ? await client.query(`delete from public.pdv_posicoes_armazenamento where ${predicate} and id=$3::uuid and ${checks} and private.has_any_module_access(array['configuracoes']::text[]) returning ${output}`,params) :
            await client.query(`update public.pdv_posicoes_armazenamento set ${fields.map((k,i)=>`${k}=$${i+9}`).join(',')},updated_at=now() where ${predicate} and id=$3::uuid and ${checks} and private.has_any_module_access(array['configuracoes']::text[]) returning ${output}`,[...params,...vals]);
          if (!result.rows.length) throw new ApiError(409,"position_changed","Posição alterada ou indisponível; atualize o catálogo.");
        }
        if (result.rows.length !== 1) throw unavailable();
        return { item:result.rows[0] };
      } catch (error) {
        if (error?.code === "23505") throw new ApiError(409,"position_duplicate","Já existe uma posição com esse código ou nome neste setor.");
        throw error;
      }
    });
  }
  async function storageOccupancy(input) {
    if (!positionsEnabled) throw unavailable();
    keys(input, ["accessToken","tenantId","area","positionIds"]);
    if (!Array.isArray(input.positionIds) || input.positionIds.length < 1 || input.positionIds.length > 200) throw failure();
    const positionIds = input.positionIds.map(id);
    if (new Set(positionIds).size !== positionIds.length) throw failure();
    return scoped(input, { modules:["caixa","ordens"], tables:["public.pdv_posicoes_armazenamento", ...orderTables, "public.itens_ordem_servico"], readOnly:true }, async ({client,tenantId,area}) => {
      const normalize = value => `translate(lower(regexp_replace(btrim(coalesce(${value},'')), '[[:space:]]+', ' ', 'g')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')`;
      const {rows} = await client.query(`with occupied as (
        select ${normalize('i.posicao_prateleira')} as location,count(*)::text as total
        from public.itens_ordem_servico i join public.ordens_servico o on o.id=i.ordem_servico_id and o.tenant_id=i.tenant_id
        join public.clientes c on c.id=o.cliente_id and c.tenant_id=o.tenant_id
        where i.tenant_id=$1::uuid and i.tenant_id=private.current_tenant_id() and nullif(btrim(i.posicao_prateleira),'') is not null
        and o.status not in ('entregue','cancelada','cancelado')
        and (($2='industrial' and o.origem='industrial' and c.classificacao='industrial') or
          ($2='residencial' and o.origem in ('residencial','loja') and c.classificacao in ('residencial','domestico')))
        and private.can_access_area(c.classificacao) group by 1)
        select p.id,coalesce(occupied.total,'0') as total from public.pdv_posicoes_armazenamento p
        left join occupied on occupied.location=${normalize('p.nome_exibicao')}
        where p.tenant_id=$1::uuid and p.tenant_id=private.current_tenant_id() and p.area=$2::text
          and p.ativo and p.id=any($3::uuid[]) and private.can_access_area($2::text)`, [tenantId,area,positionIds]);
      return {items:rows};
    });
  }
  async function position(input) {
    keys(input, ["accessToken", "tenantId", "area", "orderId", "itemId", "position"]);
    if (positionsEnabled && !Object.hasOwn(input, "position")) throw failure();
    const orderId = id(input.orderId), itemId = id(input.itemId), pos = text(input.position, 100, true);
    return scoped(input, { modules: ["caixa", "ordens"], tables: [...orderTables, "public.itens_ordem_servico"] }, async (ctx) => {
      const initial = await order(ctx, orderId);
      if (positionsEnabled) {
      if (["cancelada", "cancelado", "entregue"].includes(initial.status)) throw new ApiError(409, "position_closed", "ROL encerrado; posição não alterada.");
      const { rows: locked } = await ctx.client.query(`select id from public.ordens_servico where id=$1::uuid and tenant_id=$2::uuid and tenant_id=private.current_tenant_id() for update`, [orderId,ctx.tenantId]);
      if (locked.length !== 1) throw missing();
      const current = await order(ctx, orderId);
      if (["cancelada", "cancelado", "entregue"].includes(current.status)) throw new ApiError(409, "position_closed", "ROL encerrado; posição não alterada.");
      }
      const { rows: [check] } = await ctx.client.query(`select coalesce((select not prosecdef and
        has_function_privilege('anjolav_api',oid,'EXECUTE') from pg_proc
        where oid=to_regprocedure('public.registrar_posicao_item_rol(uuid,text)')),false) as invoker,
        exists(select 1 from public.itens_ordem_servico where id=$1::uuid and ordem_servico_id=$2::uuid
          and tenant_id=$3::uuid and tenant_id=private.current_tenant_id()) as item`, [itemId, orderId, ctx.tenantId]);
      if (check?.invoker !== true) throw unavailable();
      if (check.item !== true) throw missing();
      if (positionsEnabled) {
      const { rows: lockedItem } = await ctx.client.query(`select id from public.itens_ordem_servico where id=$1::uuid and ordem_servico_id=$2::uuid and tenant_id=$3::uuid and tenant_id=private.current_tenant_id() for update`, [itemId,orderId,ctx.tenantId]);
      if (lockedItem.length !== 1) throw missing();
      }
      const { rows: [result] } = await ctx.client.query("select public.registrar_posicao_item_rol($1::uuid,$2::text) as result", [itemId, pos]);
      if (result?.result?.orderId !== orderId) throw unavailable();
      await order(ctx, orderId);
      if (positionsEnabled) {
      const { rows: [updated] } = await ctx.client.query(`select posicao_prateleira from public.itens_ordem_servico where id=$1::uuid and ordem_servico_id=$2::uuid and tenant_id=$3::uuid and tenant_id=private.current_tenant_id()`, [itemId,orderId,ctx.tenantId]);
      if (!updated || updated.posicao_prateleira !== pos) throw unavailable();
      }
      return result.result;
    });
  }
  // The Edge actions list_payments and customer_credit_summary are read-only.
  // Keep all data reads and scope predicates in a single statement each, under
  // the caller's transaction and RLS. No service-role RPC is released here.
  async function listPayments(input) {
    if (!financialReadsEnabled) throw unavailable();
    keys(input, ["accessToken", "tenantId", "area", "orderId"]);
    const orderId = id(input.orderId);
    return scoped(input, { modules: ["caixa"], tables: ["public.ordens_servico", "public.pdv_pagamentos", "public.funcionarios"], readOnly: true }, async ({ client, account, tenantId, area }) => {
      const { rows } = await client.query(`select
        (private.is_tenant_admin_member($1::uuid) and private.is_tenant_admin($1::uuid)
          and private.admin_mfa_satisfied($1::uuid)
          and (select count(*)=1 from public.funcionarios f where f.tenant_id=$1::uuid and f.user_id=$2::uuid and f.ativo)) as admin,
        coalesce((select jsonb_agg(jsonb_build_object(
          'id',p.id,'metodo',p.metodo,'provedor',p.provedor,'momento',p.momento,'status',p.status,
          'status_provedor',p.status_provedor,'valor',p.valor,'valor_recebido',p.valor_recebido,'troco',p.troco,
          'parcelas',p.parcelas,'bandeira',p.bandeira,'nsu',p.nsu,'codigo_autorizacao',p.codigo_autorizacao,
          'confirmado_em',p.confirmado_em,'cancelado_em',p.cancelado_em,'created_at',p.created_at,'metadata',p.metadata)
          order by p.created_at desc) from public.pdv_pagamentos p
          where p.tenant_id=o.tenant_id and p.ordem_servico_id=o.id), '[]'::jsonb) as payments
        from public.ordens_servico o where o.id=$3::uuid and o.tenant_id=$1::uuid
          and o.tenant_id=private.current_tenant_id() and auth.uid()=$2::uuid
          and private.has_any_module_access(array['caixa']::text[]) and private.can_access_area($4::text)
          and (select count(*)=1 from public.funcionarios f where f.tenant_id=$1::uuid and f.user_id=$2::uuid and f.ativo)
          and (case when o.operation_type::text='industrial' then 'industrial'
                    when o.operation_type::text='domestico' then 'residencial'
                    when o.origem='loja' then 'residencial' else o.origem::text end)=$4::text`, [tenantId, account.id, orderId, area]);
      if (rows.length !== 1 || !Array.isArray(rows[0].payments)) throw missing();
      const admin = rows[0].admin === true;
      const payments = rows[0].payments.map(p => {
        const reversible = ['CONFIRMADO', 'EM_REVISAO'].includes(p.status);
        const manual = ['MANUAL', 'LEGACY'].includes(p.provedor);
        const reason = p.status === 'ESTORNADO' ? 'Pagamento já estornado'
          : ['ASAAS', 'TERMINAL_EXTERNO'].includes(p.provedor) ? 'Exige estorno no provedor externo'
          : p.metodo === 'FIDELIDADE' ? 'Exige reversão específica dos pontos' : undefined;
        return { ...p, valor_alocado: Number(p.valor) || 0, valor_nao_alocado: 0,
          canReverse: admin && reversible && (manual || p.provedor === 'CREDITO_CLIENTE') && p.metodo !== 'FIDELIDADE',
          canEdit: admin && reversible && manual && p.metodo !== 'FIDELIDADE',
          ...(reason ? { reversalUnavailableReason: reason } : {}) };
      });
      return { success: true, payments };
    });
  }
  async function customerCreditSummary(input) {
    if (!financialReadsEnabled) throw unavailable();
    keys(input, ["accessToken", "tenantId", "area", "clientId"]);
    const clientId = id(input.clientId);
    return scoped(input, { modules: ["caixa"], tables: ["public.clientes", "public.pdv_credit_accounts", "public.pdv_credit_ledger", "public.funcionarios"], readOnly: true }, async ({ client, account, tenantId, area }) => {
      const { rows } = await client.query(`select jsonb_build_object(
        'saldo',coalesce((select a.balance from public.pdv_credit_accounts a
          where a.tenant_id=c.tenant_id and a.client_id=c.id),0),
        'lancamentos',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'tipo',l.entry_type,'valor',l.amount,
          'saldoApos',l.balance_after,'formaPagamento',l.payment_method,'descricao',l.reason,'rolId',l.order_id,'criadoEm',l.created_at)
          order by l.created_at desc) from (select id,entry_type,amount,balance_after,payment_method,reason,order_id,created_at
          from public.pdv_credit_ledger where tenant_id=c.tenant_id and client_id=c.id order by created_at desc limit 20) l), '[]'::jsonb)) as credit
        from public.clientes c where c.id=$3::uuid and c.tenant_id=$1::uuid and c.tenant_id=private.current_tenant_id()
          and c.ativo and auth.uid()=$2::uuid and private.has_any_module_access(array['caixa']::text[])
          and private.can_access_area($4::text) and private.can_access_area(c.classificacao)
          and (select count(*)=1 from public.funcionarios f where f.tenant_id=$1::uuid and f.user_id=$2::uuid and f.ativo)
          and (($4='industrial' and c.classificacao='industrial') or ($4='residencial' and c.classificacao in ('residencial','domestico')))`, [tenantId, account.id, clientId, area]);
      if (rows.length !== 1 || !object(rows[0].credit) || !Array.isArray(rows[0].credit.lancamentos)) throw missing();
      return { success: true, credit: rows[0].credit };
    });
  }
  async function capacity(input) {
    if (!capacityReadEnabled) throw unavailable();
    keys(input, ["accessToken", "tenantId", "area", "deliveryDate"]);
    const deliveryDate = date(input.deliveryDate);
    return scoped(input, { modules: ["caixa"], tables: ["public.pdv_capacidade_configuracoes", "public.pdv_capacidades_diarias", "public.ordens_servico", "public.itens_ordem_servico", "public.clientes", "public.funcionarios"], readOnly: true }, async ({ client, account, tenantId, area }) => {
      const { rows: [guard] } = await client.query(`select p.prosecdef and r.rolname='anjolav_capacity_reader'
        and not (r.rolcanlogin or r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication)
        and not exists (select 1 from pg_auth_members m where m.roleid=r.oid or m.member=r.oid)
        and not exists (select 1 from pg_class c where c.relowner=r.oid)
        and not exists (select 1 from pg_proc other where other.proowner=r.oid and other.oid<>p.oid)
        and not exists (select 1 from pg_namespace n where n.nspname in ('private','public','auth') and has_schema_privilege(r.oid,n.oid,'CREATE'))
        and md5(pg_get_functiondef(p.oid))=$1
        and has_function_privilege(current_user,p.oid,'EXECUTE')
        and not exists (select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
          where a.privilege_type='EXECUTE' and a.grantee not in (p.proowner,current_user::regrole::oid))
        and (select count(*)=1 from public.funcionarios f where f.tenant_id=$2::uuid and f.user_id=$3::uuid and f.ativo) as safe
        from pg_proc p join pg_roles r on r.oid=p.proowner
        where p.oid=to_regprocedure('private.pdv_capacity_snapshot(uuid,text,date)')`,
      ["b2a1500ab01eb29ad34d224aba39ae7", tenantId, account.id]);
      if (guard?.safe !== true) throw unavailable();
      const { rows } = await client.query(`select private.pdv_capacity_snapshot($1::uuid,$2::text,$3::date) as capacity`, [tenantId, area, deliveryDate]);
      const result = rows[0]?.capacity;
      if (rows.length !== 1 || !object(result) || result.area !== area || result.date !== deliveryDate ||
          typeof result.configured !== "boolean" || typeof result.reserved !== "number" || !Number.isFinite(result.reserved) || result.reserved < 0 ||
          (result.configured ? typeof result.limit !== "number" || !Number.isFinite(result.limit) || result.limit <= 0 ||
            typeof result.available !== "number" || !Number.isFinite(result.available) || result.available < 0 ||
            Math.abs(result.available - Math.max(result.limit - result.reserved, 0)) > 0.000001 :
            result.limit !== null || result.available !== null || result.reserved !== 0)) throw unavailable();
      return { success: true, capacity: result };
    });
  }
  async function offlineCreate(input) {
    if (!object(input)) throw failure();
    const { expectedActorId, ...sale } = input;
    return create(sale, true, id(expectedActorId));
  }
  return Object.freeze({ openCashRegisters, search, items, create: input => create(input), offlineReady, offlineCreate, receive, receiveDomestic, close, position, storagePositions, storageOccupancy, listPayments, customerCreditSummary, capacity });
}
