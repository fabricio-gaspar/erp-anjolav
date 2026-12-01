import { ApiError } from "./auth-service.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const AREAS = new Set(["industrial", "residencial", "central"]);
const MODULES = Object.freeze(["produtos"]);
const invalid = () => new ApiError(400, "invalid_request", "Parâmetros de catálogo inválidos.");
const forbidden = () => new ApiError(403, "catalog_forbidden", "Sem acesso ao catálogo nesta empresa e área.");
const unavailable = () => new ApiError(503, "catalog_security_unavailable", "Não foi possível verificar a segurança do catálogo.");
const missing = () => new ApiError(404, "catalog_item_not_found", "Item de catálogo não encontrado.");

// The existing catalogue stores products and laundry services together in
// public.produtos; it has no product/service discriminator. Do not claim the
// services endpoint contains only services, or infer customer-specific prices.
const CATALOG_FIELDS = `p.id, p.nome, p.codigo, p.descricao, p.preco::text as preco,
  p.tabelas_preco, p.unidade, p.unidade_negocio, p.categoria, p.porte, p.status,
  p.peso_medio_kg, p.tempo_processo_min, p.processo_lavagem, p.temperatura_maxima,
  p.requer_secadora, p.cor, p.composicao, p.instrucoes_especiais, p.created_at, p.updated_at`;
const SERVICE_FIELDS = `p.id, p.nome, p.codigo, p.preco::text as preco, p.tabelas_preco,
  p.unidade, p.unidade_negocio, p.categoria`;

function scope(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw invalid();
  const { accessToken, tenantId, area } = input;
  if (typeof accessToken !== "string" || !accessToken) throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
  if (typeof tenantId !== "string" || !UUID.test(tenantId) || !AREAS.has(area)) throw invalid();
  return { accessToken, tenantId: tenantId.toLowerCase(), area };
}

function pageInput(input) {
  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? 25;
  const term = input.term ?? "";
  const category = input.category ?? "all";
  const businessUnit = input.businessUnit ?? "all";
  const letter = input.letter ?? "TODOS";
  if (!Number.isSafeInteger(page) || page < 1 || page > 400 ||
      !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 ||
      typeof term !== "string" || term.length > 80 || term.includes("\0") ||
      typeof category !== "string" || category.length > 120 || category.includes("\0") ||
      !["all", "ID1", "ID2", "ambos"].includes(businessUnit) ||
      typeof letter !== "string" || (letter !== "TODOS" && !/^[A-Z]$/.test(letter))) throw invalid();
  const normalized = term.normalize("NFKC").trim();
  if (normalized.length > 80) throw invalid();
  return { page, pageSize, term: normalized, category, businessUnit, letter };
}

async function withScope(authService, input, callback) {
  const { accessToken, tenantId, area } = scope(input);
  return authService.authenticate(accessToken, async ({ account, client }) => {
    if (!account?.id || typeof client?.query !== "function") throw unavailable();
    const result = await client.query(`select current_user = 'anjolav_api' as api_role,
      coalesce(row_security_active(to_regclass('public.produtos')), false) as product_rls,
      auth.uid() = $1::uuid as actor,
      private.current_tenant_id() = $2::uuid as tenant,
      private.has_any_module_access($3::text[]) as module,
      private.can_access_area($4::text) as area`, [account.id, tenantId, MODULES, area]);
    const security = result.rows?.length === 1 ? result.rows[0] : null;
    if (security?.api_role !== true || security?.product_rls !== true) throw unavailable();
    if (security.actor !== true || security.tenant !== true || security.module !== true || security.area !== true) throw forbidden();
    return callback({ account, client, tenantId, area });
  }, { readOnly: true });
}

// Checks are repeated in the data statement, including tenant and area on every
// returned row. No role with BYPASSRLS, schema owner or privileged view is used.
const WHERE_SCOPE = `p.tenant_id = $1::uuid
  and row_security_active(to_regclass('public.produtos'))
  and auth.uid() = $2::uuid and p.tenant_id = private.current_tenant_id()
  and private.has_any_module_access($3::text[]) and private.can_access_area($4::text)
  and (($4 = 'industrial' and p.unidade_negocio in ('ID1','ambos'))
    or ($4 = 'residencial' and p.unidade_negocio in ('ID2','ambos'))
    or ($4 = 'central' and (p.unidade_negocio in ('ID1','ID2','ambos') or p.unidade_negocio is null)))`;
const WHERE_FILTERS = `($5::text = '' or position(lower($5::text) in lower(p.nome)) > 0
    or position(lower($5::text) in lower(coalesce(p.codigo, ''))) > 0)
  and ($6::text = 'all' or ($6 = 'active' and p.status = 'ativo') or ($6 = 'inactive' and p.status = 'inativo'))
  and ($7::text = 'all' or p.categoria = $7)
  and ($8::text = 'all' or p.unidade_negocio = $8)
  and ($9::text = 'TODOS' or left(upper(p.nome), 1) = $9)`;

export function createCatalogService({ authService } = {}) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate é obrigatório");

  async function list(input, { services = false } = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw invalid();
    const pagination = pageInput(input || {});
    const status = services ? "active" : (input.status ?? "all");
    if (!["all", "active", "inactive"].includes(status)) throw invalid();
    return withScope(authService, input, async ({ account, client, tenantId, area }) => {
      const params = [tenantId, account.id, MODULES, area, pagination.term, status, pagination.category, pagination.businessUnit, pagination.letter];
      const result = await client.query(`select ${services ? SERVICE_FIELDS : CATALOG_FIELDS}, count(*) over()::text as __total
        from public.produtos p
        where ${WHERE_SCOPE} and ${WHERE_FILTERS}
        order by p.nome, p.id limit $10::integer offset $11::integer`,
      [...params, pagination.pageSize, (pagination.page - 1) * pagination.pageSize]);
      if (!Array.isArray(result.rows)) throw unavailable();
      let rawTotal = result.rows[0]?.__total;
      if (rawTotal === undefined) {
        const count = await client.query(`select count(*)::text as total from public.produtos p
          where ${WHERE_SCOPE} and ${WHERE_FILTERS}`, params);
        if (count.rows?.length !== 1) throw unavailable();
        rawTotal = count.rows[0]?.total;
      }
      if (typeof rawTotal !== "string" || !/^(0|[1-9][0-9]*)$/.test(rawTotal)) throw unavailable();
      const total = Number(rawTotal);
      if (!Number.isSafeInteger(total)) throw unavailable();
      const items = result.rows.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "__total")));
      return { items, total, page: pagination.page, pageSize: pagination.pageSize,
        hasMore: pagination.page * pagination.pageSize < total };
    });
  }

  async function get(input = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input) || typeof input.productId !== "string" || !UUID.test(input.productId)) throw invalid();
    return withScope(authService, input, async ({ account, client, tenantId, area }) => {
      const result = await client.query(`select ${CATALOG_FIELDS} from public.produtos p
        where ${WHERE_SCOPE} and p.id = $5::uuid limit 2`,
      [tenantId, account.id, MODULES, area, input.productId.toLowerCase()]);
      if (!Array.isArray(result.rows)) throw unavailable();
      if (result.rows.length !== 1) throw missing();
      return result.rows[0];
    });
  }

  return Object.freeze({ listProducts: (input) => list(input), listServices: (input) => list(input, { services: true }), getProduct: get });
}
