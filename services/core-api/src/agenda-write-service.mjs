import { ApiError } from "./auth-service.mjs";
import { guardContext } from "./pdv-service.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const invalid = () => new ApiError(400, "invalid_agenda_input", "Dados do agendamento inválidos.");
const denied = () => new ApiError(403, "agenda_forbidden", "Agenda indisponível para esta empresa e área.");
const unavailable = () => new ApiError(503, "agenda_write_security_unavailable", "Escrita da agenda indisponível.");
const conflict = () => new ApiError(409, "agenda_conflict", "Agendamento indisponível ou alterado. Atualize a consulta.");
function exact(value, keys) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(k => !keys.includes(k))) throw invalid();
}
function date(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) throw invalid();
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value) throw invalid();
  return value;
}
function text(value, limit) {
  if (typeof value !== "string" || value.includes("\0") || value.length > limit) throw invalid();
  return value.trim();
}

// An independently audited database readiness function is intentionally required
// but not installed here. Merely enabling a flag cannot open this write path.
export function createAgendaWriteService({ authService }) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate é obrigatório");
  async function change(input) {
    exact(input, ["accessToken", "tenantId", "area", "id", "revision", "action", "data"]);
    if (typeof input.accessToken !== "string" || !input.accessToken) throw new ApiError(401, "invalid_session", "Entre novamente.");
    if (![input.tenantId, input.id].every(v => typeof v === "string" && UUID.test(v)) ||
        !["residencial", "industrial"].includes(input.area) || typeof input.revision !== "string" ||
        !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:[+-]\d{2}(?::\d{2})?)?$/.test(input.revision)) throw invalid();
    let value1 = null, value2 = null;
    if (input.action === "reschedule") {
      exact(input.data, ["date", "time"]);
      value1 = date(input.data.date);
      value2 = input.data.time;
      if (value2 !== null && (typeof value2 !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value2))) throw invalid();
    } else if (input.action === "observe") {
      exact(input.data, ["notes"]); value1 = text(input.data.notes, 4000);
    } else if (input.action === "cancel") {
      exact(input.data, ["reason"]); value1 = text(input.data.reason, 1000);
    } else throw invalid();
    return authService.authenticate(input.accessToken, async ({ client, account }) => {
      await client.query("set local search_path = pg_catalog");
      const { rows: [s] } = await client.query(`select current_database() ~ '^anjolav_acl_clone_[a-z0-9_]+$' as clone,
        current_user='anjolav_api' as api,
        coalesce((select not (rolsuper or rolbypassrls) from pg_roles where rolname=current_user),false) as restricted,
        coalesce((select bool_and(coalesce(row_security_active(to_regclass(t)),false)) from unnest($1::text[]) t),false) as rls,
        to_regprocedure('private.agenda_write_ready_dev()') is not null as installed`, [["public.agendamentos", "public.clientes"]]);
      if (s?.clone !== true || s.api !== true || s.restricted !== true || s.rls !== true || s.installed !== true) throw unavailable();
      await guardContext(client);
      const { rows: [ready] } = await client.query("select private.agenda_write_ready_dev() as ok");
      if (ready?.ok !== true) throw unavailable();
      const { rows: [access] } = await client.query(`select auth.uid()=$1::uuid as actor, private.current_tenant_id()=$2::uuid as tenant,
        private.has_any_module_access(array['agenda']::text[]) as module, private.can_access_area($3::text) as area`,
      [account.id, input.tenantId, input.area]);
      if (access?.actor !== true || access.tenant !== true || access.module !== true || access.area !== true) throw denied();
      try {
        // Fixed allowlisted SET clauses avoid firing unrelated UPDATE OF triggers.
        const assignments = {
          reschedule: "data=$6::date, horario=$7::time",
          observe: "observacoes=nullif($6::text,'')",
          cancel: "status='cancelado', observacoes=case when $6::text<>'' then btrim(concat_ws(E'\\n', nullif(a.observacoes,''), '[Cancelado] ' || $6::text)) else a.observacoes end",
        };
        const limit = input.action === "cancel" ? "and length(coalesce(a.observacoes,'')) + length($6::text) + 14 <= 4000" : "";
        const args = [input.id, input.tenantId, account.id, input.area, input.revision, value1];
        if (input.action === "reschedule") args.push(value2);
        const { rows } = await client.query(`update public.agendamentos a set ${assignments[input.action]}, updated_at=clock_timestamp()
        from public.clientes c
        where a.id=$1::uuid and a.tenant_id=$2::uuid and a.tenant_id=private.current_tenant_id()
          and c.id=a.cliente_id and c.tenant_id=a.tenant_id and auth.uid()=$3::uuid
          and private.has_any_module_access(array['agenda']::text[]) and private.can_access_area($4::text)
          and private.can_access_area(c.classificacao::text)
          and (($4='industrial' and (a.operation_type::text='industrial' or (a.operation_type is null and c.classificacao='industrial')))
            or ($4='residencial' and (a.operation_type::text='domestico' or (a.operation_type is null and c.classificacao in ('domestico','residencial')))))
          and a.updated_at::text=$5 and (a.status is null or a.status not in ('cancelado','realizado')) ${limit}
        returning a.id`, args);
        if (rows.length !== 1) throw conflict();
        return { id: rows[0].id };
      } catch (error) {
        if (["22023", "22007", "22008", "23502", "23514"].includes(error.code)) throw invalid();
        if (error.code === "42501") throw denied();
        throw error;
      }
    }, { readOnly: false });
  }
  return Object.freeze({ change });
}
