import { ApiError } from "./auth-service.mjs";
import { guardContext } from "./pdv-service.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DAYS = new Set(["seg", "ter", "qua", "qui", "sex", "sab", "dom"]);
const FIELDS = Object.freeze(["departamento", "data_admissao", "carga_horaria", "dias_trabalhados"]);
const OUTPUT = "id,user_id,nome,cargo,departamento,ativo,data_admissao,carga_horaria,dias_trabalhados";
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const bad = () => new ApiError(400, "invalid_request", "Parâmetros de funcionário inválidos.");
const denied = () => new ApiError(403, "employee_forbidden", "Acesso administrativo indisponível para esta empresa.");
const unavailable = () => new ApiError(503, "employee_security_unavailable", "Não foi possível validar a segurança da gestão de funcionários.");
const missing = () => new ApiError(404, "employee_not_found", "Funcionário indisponível.");
function uuid(value) {
  if (typeof value !== "string" || !UUID.test(value)) throw bad();
  return value.toLowerCase();
}
function date(value) {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) throw bad();
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value) throw bad();
  return value;
}
function parsePatch(input) {
  const result = {};
  for (const key of FIELDS) {
    if (!Object.hasOwn(input, key)) continue;
    const value = input[key];
    if (key === "departamento") {
      if (value === null || value === "") result[key] = null;
      else if (typeof value === "string" && !value.includes("\0") && value.trim().length <= 120) result[key] = value.trim() || null;
      else throw bad();
    } else if (key === "data_admissao") result[key] = date(value);
    else if (key === "carga_horaria") {
      if (value === null) result[key] = null;
      else if (Number.isInteger(value) && value >= 1 && value <= 80) result[key] = value;
      else throw bad();
    } else {
      if (value === null) result[key] = null;
      else if (Array.isArray(value) && value.length <= 7 && new Set(value).size === value.length && value.every(day => typeof day === "string" && DAYS.has(day))) result[key] = value;
      else throw bad();
    }
  }
  if (!Object.keys(result).length) throw bad();
  return result;
}

// Own authentication; every query runs as anjolav_api under caller claims and RLS.
// No credential, role, membership, user status or driver mutation is exposed.
export function createEmployeeService({ authService, logger = console }) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate é obrigatório");
  async function manage(input) {
    if (!object(input) || typeof input.accessToken !== "string" || !input.accessToken) throw bad();
    const tenantId = uuid(input.tenantId);
    const action = input.action;
    if (typeof action !== "string" || !/^[a-z-]{1,40}$/.test(action)) throw bad();
    const supported = ["health", "search", "get", "update"].includes(action);
    const allowed = new Set(["accessToken", "tenantId", "action", ...(["get", "update"].includes(action) ? ["employeeId"] : []), ...(action === "search" ? ["term"] : []), ...(action === "update" ? [...FIELDS, "expected"] : [])]);
    if (supported && Object.keys(input).some(key => !allowed.has(key))) throw bad();
    const employeeId = ["get", "update"].includes(action) ? uuid(input.employeeId) : null;
    let term = null;
    if (action === "search") {
      if (typeof input.term !== "string" || input.term.includes("\0") || input.term.trim().length < 2 || input.term.trim().length > 80) throw bad();
      term = input.term.trim();
    }
    const patch = action === "update" ? parsePatch(input) : null;
    let expected = null;
    if (action === "update") {
      if (!object(input.expected) || Object.keys(input.expected).some(key => !FIELDS.includes(key))) throw bad();
      expected = parsePatch(input.expected);
      if (FIELDS.some(field => Object.hasOwn(patch, field) !== Object.hasOwn(expected, field))) throw bad();
    }
    let actorId;
    const result = await authService.authenticate(input.accessToken, async ({ account, client }) => {
      actorId = account.id;
      await client.query("set local search_path = pg_catalog");
      try { await guardContext(client); } catch { throw unavailable(); }
      const { rows: [security] } = await client.query(`select current_user='anjolav_api' as api,
        (current_database()='anjolav_dev_proprio' or current_database() ~ '^anjolav_acl_clone_[a-z0-9_]+$') as dev,
        coalesce(row_security_active(to_regclass('public.funcionarios')),false) as rls,
        auth.uid()=$1::uuid as actor, private.current_tenant_id()=$2::uuid as tenant,
        private.is_tenant_admin_member($2::uuid) as member_admin,
        private.is_tenant_admin($2::uuid) as admin,
        private.admin_mfa_satisfied($2::uuid) as mfa,
        (select count(*)=1 from public.funcionarios f where f.user_id=$1::uuid and f.tenant_id=$2::uuid and f.ativo) as active_employee`,
      [account.id, tenantId]);
      if (security?.api !== true || security.dev !== true || security.rls !== true) throw unavailable();
      if (security.actor !== true || security.tenant !== true || security.member_admin !== true || security.admin !== true || security.mfa !== true || security.active_employee !== true) throw denied();
      if (!supported) throw new ApiError(501, "employee_action_unavailable", "Esta ação ainda não está disponível na API própria.");
      if (action === "health") return { success: true };
      const baseConditions = `tenant_id=$1::uuid and tenant_id=private.current_tenant_id()
        and auth.uid()=$2::uuid and row_security_active(to_regclass('public.funcionarios'))
        and private.is_tenant_admin_member($1::uuid) and private.is_tenant_admin($1::uuid)
        and private.admin_mfa_satisfied($1::uuid)
        and (select count(*)=1 from public.funcionarios actor where actor.user_id=$2::uuid and actor.tenant_id=$1::uuid and actor.ativo)`;
      if (action === "search") {
        const { rows } = await client.query(`select ${OUTPUT} from public.funcionarios where ${baseConditions}
          and position(lower($3::text) in lower(nome)) > 0 order by nome,id limit 31`, [tenantId, account.id, term]);
        return { items: rows.slice(0, 30), hasMore: rows.length > 30, partial: true };
      }
      if (action === "get") {
        const { rows } = await client.query(`select ${OUTPUT} from public.funcionarios where ${baseConditions} and id=$3::uuid limit 2`, [tenantId, account.id, employeeId]);
        if (rows.length !== 1) throw missing();
        return { employee: rows[0], partial: true };
      }
      // Trigger bodies and UPDATE rewrite rules have not been inventoried in
      // this checkout. Never release an unaudited side effect as an admin API.
      const { rows: [shape] } = await client.query(`select c.relkind='r'
        and current_setting('session_replication_role')='origin'
        and not exists(select 1 from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal
          and t.tgenabled in ('O','A') and (t.tgtype::integer & 16)<>0)
        and not exists(select 1 from pg_rewrite r where r.ev_class=c.oid and r.ev_type='2' and r.ev_enabled in ('O','A')) as safe
        from pg_class c where c.oid=to_regclass('public.funcionarios')`);
      if (shape?.safe !== true) throw unavailable();
      const entries = FIELDS.filter(field => Object.hasOwn(patch, field));
      // Names originate exclusively from the frozen allowlist above.
      const assignments = [...entries.map((field, index) => `${field}=$${index + 4}${field === "dias_trabalhados" ? "::text[]" : ""}`), "updated_at=now()"].join(",");
      const comparisons = entries.map((field, index) => `${field} is not distinct from $${index + 4 + entries.length}${field === "dias_trabalhados" ? "::text[]" : ""}`).join(" and ");
      const { rows } = await client.query(`update public.funcionarios set ${assignments} where ${baseConditions} and id=$3::uuid and ${comparisons} returning ${OUTPUT}`,
        [tenantId, account.id, employeeId, ...entries.map(field => patch[field]), ...entries.map(field => expected[field])]);
      if (rows.length !== 1) {
        const visible = await client.query(`select 1 from public.funcionarios where ${baseConditions} and id=$3::uuid limit 1`, [tenantId, account.id, employeeId]);
        if (!visible.rows.length) throw missing();
        throw new ApiError(409, "employee_changed", "O funcionário foi alterado. Pesquise novamente antes de salvar.");
      }
      return { employee: rows[0], partial: true };
    }, { readOnly: action !== "update" });
    if (action === "update") {
      // Operational log only: no names, values, credentials or tokens.
      // This is not a substitute for a transactional audit trail.
      try { logger.info?.("employee_profile_updated", { tenantId, actorId, employeeId, fields: Object.keys(patch) }); } catch { /* transaction already committed */ }
    }
    return result;
  }
  return Object.freeze({ manage });
}
