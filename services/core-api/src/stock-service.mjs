import { ApiError } from "./auth-service.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9:._-]{8,150}$/;
const AREAS = new Set(["industrial", "residencial", "central"]);
const invalid = () => new ApiError(400, "invalid_request", "Parâmetros de estoque inválidos.");
const unavailable = () => new ApiError(503, "stock_security_unavailable", "Estoque indisponível neste ambiente.");
const forbidden = () => new ApiError(403, "stock_forbidden", "Acesso ao estoque não autorizado nesta empresa e área.");

function validateScope(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      typeof input.tenantId !== "string" || !UUID.test(input.tenantId) || !AREAS.has(input.area)) throw invalid();
  if (typeof input.accessToken !== "string" || !input.accessToken) throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
  return { tenantId: input.tenantId.toLowerCase(), area: input.area, accessToken: input.accessToken };
}
function id(value) {
  if (typeof value !== "string" || !UUID.test(value)) throw invalid();
  return value.toLowerCase();
}
function pagination(input) {
  const page = input.page ?? 1, pageSize = input.pageSize ?? 25, term = input.term ?? "";
  if (!Number.isSafeInteger(page) || page < 1 || page > 400 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 ||
      typeof term !== "string" || term.includes("\0") || term.length > 80) throw invalid();
  const normalized = term.normalize("NFKC").trim();
  if (normalized.length > 80) throw invalid();
  return { page, pageSize, term: normalized };
}
function movement(input) {
  const productId = id(input.productId), locationId = id(input.locationId);
  if (!["entrada", "saida"].includes(input.type) || typeof input.quantity !== "string" ||
      !/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/.test(input.quantity) || Number(input.quantity) <= 0 ||
      typeof input.reason !== "string" || input.reason.includes("\0") || input.reason.trim().length < 3 || input.reason.trim().length > 500 ||
      typeof input.idempotencyKey !== "string" || !KEY.test(input.idempotencyKey)) throw invalid();
  return { productId, locationId, type: input.type, quantity: input.quantity, reason: input.reason.trim(), key: input.idempotencyKey };
}

export function createStockService({ authService } = {}) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate é obrigatório");
  async function scoped(input, callback, readOnly) {
    const scope = validateScope(input);
    return authService.authenticate(scope.accessToken, async ({ account, client }) => {
      // Names alone are not proof of physical isolation. The SQL script has its own guard.
      const { rows: [s] } = await client.query(`select current_database() ~ '^anjolav_acl_clone_[a-z0-9_]+$' as isolated_name,
        current_user = 'anjolav_api' as api_role, auth.uid() = $1::uuid as actor,
        private.current_tenant_id() = $2::uuid as tenant,
        private.has_any_module_access(array['produtos']::text[]) as module,
        private.can_access_area($3::text) as area`, [account.id, scope.tenantId, scope.area]);
      if (s?.isolated_name !== true || s.api_role !== true) throw unavailable();
      if (s.actor !== true || s.tenant !== true || s.module !== true || s.area !== true) throw forbidden();
      return callback(client, scope);
    }, { readOnly });
  }
  async function list(input) {
    const p = pagination(input);
    return scoped(input, async (client, s) => {
      const { rows } = await client.query("select private.anjolav_stock_search_dev($1::uuid,$2::text,$3::text,$4::integer,$5::integer) as result", [s.tenantId, s.area, p.term, p.page, p.pageSize]);
      if (rows.length !== 1 || !rows[0].result || typeof rows[0].result !== "object") throw unavailable();
      return rows[0].result;
    }, true);
  }
  async function history(input) {
    const p = pagination(input);
    return scoped(input, async (client, s) => {
      const { rows } = await client.query("select private.anjolav_stock_history_dev($1::uuid,$2::text,$3::text,$4::integer,$5::integer) as result", [s.tenantId, s.area, p.term, p.page, p.pageSize]);
      if (rows.length !== 1 || !rows[0].result || typeof rows[0].result !== "object") throw unavailable();
      return rows[0].result;
    }, true);
  }
  async function move(input) {
    const m = movement(input);
    return scoped(input, async (client, s) => {
      try {
        const { rows } = await client.query("select private.anjolav_stock_move_dev($1::uuid,$2::text,$3::uuid,$4::uuid,$5::text,$6::numeric,$7::text,$8::text) as result", [s.tenantId, s.area, m.productId, m.locationId, m.type, m.quantity, m.reason, m.key]);
        if (rows.length !== 1 || !rows[0].result || typeof rows[0].result !== "object") throw unavailable();
        return rows[0].result;
      } catch (error) {
        if (error?.code === "P1001") throw new ApiError(409, "stock_unavailable", "Produto, local ou saldo indisponível.");
        if (error?.code === "P1002" || error?.code === "23505") throw new ApiError(409, "stock_idempotency_conflict", "Chave de operação indisponível ou já usada com outros dados.");
        if (error?.code === "42501") throw forbidden();
        throw error;
      }
    }, false);
  }
  return Object.freeze({ list, history, move });
}
