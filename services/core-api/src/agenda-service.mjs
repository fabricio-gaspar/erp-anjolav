import { ApiError } from "./auth-service.mjs";
import { guardContext } from "./pdv-service.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bad = () => new ApiError(400, "invalid_request", "Parâmetros da agenda inválidos.");
const denied = () => new ApiError(403, "agenda_forbidden", "Agenda indisponível para esta empresa.");
const unavailable = () => new ApiError(503, "agenda_security_unavailable", "Segurança da agenda indisponível.");
function date(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) throw bad();
  const d = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(d.valueOf()) || d.toISOString().slice(0, 10) !== value) throw bad();
  return value;
}

// This is a DEV-only read slice. The role and claims are established by auth;
// the security checks and data query run in the same read-only transaction.
export function createAgendaService({ authService }) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate é obrigatório");
  async function list(input) {
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).some(key => !["accessToken", "tenantId", "start", "end", "incompleteOnly", "page", "size"].includes(key))) throw bad();
    if (typeof input.accessToken !== "string" || !input.accessToken) throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
    if (typeof input.tenantId !== "string" || !UUID.test(input.tenantId)) throw bad();
    const tenantId = input.tenantId.toLowerCase();
    const start = date(input.start), end = date(input.end);
    if (start > end || (Date.parse(end) - Date.parse(start)) / 86400000 > 366) throw bad();
    const page = input.page ?? 1, size = input.size ?? 50, incompleteOnly = input.incompleteOnly ?? false;
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000 || !Number.isSafeInteger(size) || size < 1 || size > 100 || typeof incompleteOnly !== "boolean") throw bad();
    return authService.authenticate(input.accessToken, async ({ client, account }) => {
      await client.query("set local search_path = pg_catalog");
      await guardContext(client);
      const { rows: [s] } = await client.query(`select current_user='anjolav_api' as api,
        current_database() ~ '^anjolav_acl_clone_[a-z0-9_]+$' as clone,
        coalesce(row_security_active(to_regclass('public.eventos_agenda')),false) as rls,
        auth.uid()=$1::uuid as actor, private.current_tenant_id()=$2::uuid as tenant,
        private.has_any_module_access(array['agenda']::text[]) as module`, [account.id, tenantId]);
      if (s?.api !== true || s.clone !== true || s.rls !== true) throw unavailable();
      if (s.actor !== true || s.tenant !== true || s.module !== true) throw denied();
      const { rows } = await client.query(`select e.id,e.titulo,e.descricao,e.data_evento::text as data_evento,
        e.horario::text as horario,e.tipo,e.cor,e.concluido,e.created_at,e.updated_at
        from public.eventos_agenda e
        where e.tenant_id=$1::uuid and e.tenant_id=private.current_tenant_id()
          and auth.uid()=$2::uuid and private.has_any_module_access(array['agenda']::text[])
          and row_security_active(to_regclass('public.eventos_agenda'))
          and e.data_evento between $3::date and $4::date
          and (not $5::boolean or e.concluido=false)
        order by e.data_evento,e.horario nulls last,e.id limit $6::integer offset $7::integer`,
      [tenantId, account.id, start, end, incompleteOnly, size + 1, (page - 1) * size]);
      if (!Array.isArray(rows)) throw unavailable();
      return { items: rows.slice(0, size), page, hasMore: rows.length > size };
    }, { readOnly: true });
  }
  async function appointments(input) {
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).some(key => !["accessToken", "tenantId", "area", "start", "end", "pendingOnly", "type", "page", "size"].includes(key))) throw bad();
    if (typeof input.accessToken !== "string" || !input.accessToken) throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
    if (typeof input.tenantId !== "string" || !UUID.test(input.tenantId) || !["residencial", "industrial"].includes(input.area)) throw bad();
    const tenantId = input.tenantId.toLowerCase(), start = date(input.start), end = date(input.end);
    const page = input.page ?? 1, size = input.size ?? 50, pendingOnly = input.pendingOnly ?? false, type = input.type ?? null;
    if (start > end || (Date.parse(end) - Date.parse(start)) / 86400000 > 366 ||
        !Number.isSafeInteger(page) || page < 1 || page > 10000 || !Number.isSafeInteger(size) || size < 1 || size > 100 || typeof pendingOnly !== "boolean" || (type !== null && !["retirada", "entrega"].includes(type))) throw bad();
    return authService.authenticate(input.accessToken, async ({ client, account }) => {
      await client.query("set local search_path = pg_catalog");
      await guardContext(client);
      const { rows: [s] } = await client.query(`select current_user='anjolav_api' as api,
        (current_database()='anjolav_dev_proprio' or current_database() ~ '^anjolav_acl_clone_[a-z0-9_]+$') as dev_database,
        auth.uid()=$1::uuid as actor, private.current_tenant_id()=$2::uuid as tenant,
        private.has_any_module_access(array['agenda']::text[]) as module, private.can_access_area($3::text) as area,
        coalesce((select bool_and(coalesce(row_security_active(to_regclass(t)),false)) from unnest($4::text[]) t),false) as rls`,
      [account.id, tenantId, input.area, ['public.agendamentos', 'public.clientes', 'public.motoristas']]);
      if (s?.api !== true || s.dev_database !== true || s.rls !== true) throw unavailable();
      if (s.actor !== true || s.tenant !== true || s.module !== true || s.area !== true) throw denied();
      const { rows } = await client.query(`select a.id,a.cliente_id,a.tipo,a.data::text as data,a.horario::text as horario,
        a.frequencia,a.recorrente,a.gerado_por_configuracao_cliente,a.motorista_id,a.observacoes,a.status,a.created_at,a.updated_at::text as updated_at,
        c.razao_social, m.nome as motorista_nome
        from public.agendamentos a
        join public.clientes c on c.id=a.cliente_id and c.tenant_id=a.tenant_id
        left join public.motoristas m on m.id=a.motorista_id and m.tenant_id=a.tenant_id
        where a.tenant_id=$1::uuid and a.tenant_id=private.current_tenant_id()
          and auth.uid()=$2::uuid and private.has_any_module_access(array['agenda']::text[]) and private.can_access_area($3::text)
          and (($3='industrial' and (a.operation_type::text='industrial' or (a.operation_type is null and c.classificacao='industrial')))
            or ($3='residencial' and (a.operation_type::text='domestico' or (a.operation_type is null and c.classificacao in ('domestico','residencial')))))
          and private.can_access_area(c.classificacao::text)
          and a.data between $4::date and $5::date and (not $6::boolean or a.status is null or a.status not in ('cancelado','realizado'))
          and ($7::text is null or a.tipo=$7::text)
        order by a.data,a.horario nulls last,a.id limit $8::integer offset $9::integer`,
      [tenantId, account.id, input.area, start, end, pendingOnly, type, size + 1, (page - 1) * size]);
      if (!Array.isArray(rows)) throw unavailable();
      return { items: rows.slice(0, size), page, hasMore: rows.length > size };
    }, { readOnly: true });
  }
  return Object.freeze({ list, appointments });
}
