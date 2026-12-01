import { ApiError } from './auth-service.mjs';
import { guardContext } from './pdv-service.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const invalid = () => new ApiError(400, 'invalid_request', 'Dados de configuração inválidos.');
const unavailable = () => new ApiError(503, 'settings_security_unavailable', 'Segurança das configurações indisponível.');
const denied = () => new ApiError(403, 'settings_forbidden', 'Acesso administrativo não autorizado.');
const missing = () => new ApiError(404, 'settings_not_found', 'Registro não encontrado.');
const kinds = Object.freeze({
  category: { table: 'categorias_financeiras', fields: ['nome', 'tipo', 'cor', 'ordem', 'ativo'] },
  center: { table: 'centros_custo', fields: ['nome', 'descricao', 'ativo'] },
});
const colors = new Set(['slate','red','orange','amber','yellow','lime','green','emerald','teal','cyan','blue','indigo','violet','purple','pink','rose']);
function parse(kind, value, expected = false) {
  const fields = kinds[kind].fields;
  if (!object(value) || Object.keys(value).length !== fields.length || fields.some(k => !Object.hasOwn(value, k))) throw invalid();
  const { nome, ativo } = value;
  if (typeof nome !== 'string' || !nome.trim() || nome.length > 120 || nome.includes('\0') || typeof ativo !== 'boolean') throw invalid();
  if (kind === 'category') {
    if (!['receita','despesa'].includes(value.tipo) || !(value.cor === null || (typeof value.cor === 'string' && value.cor.length <= 120 && !value.cor.includes('\0'))) ||
        !Number.isSafeInteger(value.ordem) || value.ordem < -2147483648 || value.ordem > 2147483647) throw invalid();
  } else if (!(value.descricao === null || (typeof value.descricao === 'string' && value.descricao.length <= 1000 && !value.descricao.includes('\0')))) throw invalid();
  return Object.fromEntries(fields.map(k => [k, k === 'nome' && !expected ? value[k].trim() : value[k]]));
}
export function createAdminFinanceSettingsService({ authService }) {
  if (typeof authService?.authenticate !== 'function') throw new TypeError('authService.authenticate é obrigatório');
  async function manage(input) {
    if (!object(input) || typeof input.accessToken !== 'string' || !input.accessToken) throw new ApiError(401, 'invalid_session', 'Entre novamente.');
    const { tenantId, action, kind } = input;
    if (typeof tenantId !== 'string' || !uuid.test(tenantId) || !Object.hasOwn(kinds, kind) || !['list','create','update'].includes(action)) throw invalid();
    const allowed = ['accessToken','tenantId','action','kind', ...(action === 'create' ? ['values'] : action === 'update' ? ['id','values','expected'] : ['page'])];
    if (Object.keys(input).some(k => !allowed.includes(k))) throw invalid();
    if (action === 'update' && (typeof input.id !== 'string' || !uuid.test(input.id))) throw invalid();
    const page = input.page ?? 1;
    if (action === 'list' && (!Number.isSafeInteger(page) || page < 1 || page > 400)) throw invalid();
    const values = action !== 'list' ? parse(kind, input.values) : null;
    const expected = action === 'update' ? parse(kind, input.expected, true) : null;
    // Existing legacy colors can be preserved, but new colors use the UI palette.
    if (kind === 'category' && action !== 'list' && !colors.has(values.cor) && values.cor !== null && (!expected || values.cor !== expected.cor)) throw invalid();
    // A category cannot switch its financial nature after being linked to history.
    if (expected && kind === 'category' && expected.tipo !== values.tipo) throw invalid();
    const { table, fields } = kinds[kind];
    return authService.authenticate(input.accessToken, async ({ client, account }) => {
      await client.query('set local search_path = pg_catalog');
      try { await guardContext(client); } catch { throw unavailable(); }
      const { rows: [s] } = await client.query(`select current_user='anjolav_api' as api,
        (current_database()='anjolav_dev_proprio' or current_database() ~ '^anjolav_acl_clone_[a-z0-9_]+$') as dev,
        coalesce(row_security_active(to_regclass($3::text)),false) as rls,
        auth.uid()=$1::uuid as actor, private.current_tenant_id()=$2::uuid as tenant,
        private.is_tenant_admin_member($2::uuid) as member_admin, private.is_tenant_admin($2::uuid) as admin,
        private.admin_mfa_satisfied($2::uuid) as mfa,
        (select count(*)=1 from public.funcionarios f where f.user_id=$1::uuid and f.tenant_id=$2::uuid and f.ativo) as active_employee`,
      [account.id, tenantId, `public.${table}`]);
      if (s?.api !== true || s.dev !== true || s.rls !== true) throw unavailable();
      if (['actor','tenant','member_admin','admin','mfa','active_employee'].some(k => s[k] !== true)) throw denied();
      const scope = `tenant_id=$1::uuid and tenant_id=private.current_tenant_id() and auth.uid()=$2::uuid
        and row_security_active(to_regclass('public.${table}')) and private.is_tenant_admin_member($1::uuid)
        and private.is_tenant_admin($1::uuid) and private.admin_mfa_satisfied($1::uuid)
        and (select count(*)=1 from public.funcionarios actor where actor.user_id=$2::uuid and actor.tenant_id=$1::uuid and actor.ativo)`;
      const output = `id, ${fields.join(', ')}, created_at, updated_at`;
      if (action === 'list') {
        const { rows } = await client.query(`select ${output} from public.${table} where ${scope} order by ${kind === 'category' ? 'ordem, ' : ''}nome,id limit 101 offset $3::integer`, [tenantId, account.id, (page - 1) * 100]);
        return { items: rows.slice(0,100), page, hasMore: rows.length > 100 };
      }
      // Do not execute unknown triggers/rules during migration; inventory them first.
      const { rows: [shape] } = await client.query(`select c.relkind='r' and current_setting('session_replication_role')='origin'
        and not exists(select 1 from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal and t.tgenabled in ('O','A') and (t.tgtype::integer & $2::integer)<>0)
        and not exists(select 1 from pg_rewrite r where r.ev_class=c.oid and r.ev_type=$3::"char" and r.ev_enabled in ('O','A')) as safe
        from pg_class c where c.oid=to_regclass($1::text)`, [`public.${table}`, action === 'create' ? 4 : 16, action === 'create' ? '3' : '2']);
      if (shape?.safe !== true) throw unavailable();
      const vals = fields.map(k => values[k]);
      let result;
      if (action === 'create') {
        result = await client.query(`insert into public.${table} (tenant_id,${fields.join(',')})
          select $1::uuid,${fields.map((_,i) => `$${i+3}`).join(',')} where
          auth.uid()=$2::uuid and private.current_tenant_id()=$1::uuid and row_security_active(to_regclass('public.${table}'))
          and private.is_tenant_admin_member($1::uuid) and private.is_tenant_admin($1::uuid) and private.admin_mfa_satisfied($1::uuid)
          and (select count(*)=1 from public.funcionarios actor where actor.user_id=$2::uuid and actor.tenant_id=$1::uuid and actor.ativo)
          returning ${output}`, [tenantId,account.id,...vals]);
      } else {
        const assigns = fields.map((k,i) => `${k}=$${i+4}`).join(',');
        const checks = fields.map((k,i) => `${k} is not distinct from $${i+4+fields.length}`).join(' and ');
        result = await client.query(`update public.${table} set ${assigns}, updated_at=now() where ${scope} and id=$3::uuid and ${checks} returning ${output}`,
          [tenantId,account.id,input.id,...vals,...fields.map(k => expected[k])]);
        if (!result.rows.length) {
          const visible = await client.query(`select 1 from public.${table} where ${scope} and id=$3::uuid limit 1`, [tenantId,account.id,input.id]);
          if (!visible.rows.length) throw missing();
          throw new ApiError(409, 'settings_changed', 'O registro foi alterado. Consulte novamente antes de salvar.');
        }
      }
      if (result.rows.length !== 1) throw unavailable();
      return { item: result.rows[0] };
    }, { readOnly: action === 'list' });
  }
  return Object.freeze({ manage });
}
