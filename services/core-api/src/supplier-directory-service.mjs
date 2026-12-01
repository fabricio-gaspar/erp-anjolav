import { ApiError } from './auth-service.mjs';
import { guardContext } from './pdv-service.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bad = () => new ApiError(400, 'invalid_request', 'Parâmetros de fornecedores inválidos.');
const denied = () => new ApiError(403, 'supplier_forbidden', 'Consulta de fornecedores não autorizada.');
const unavailable = () => new ApiError(503, 'supplier_security_unavailable', 'Consulta de fornecedores indisponível.');

// Read-only, explicitly scoped; this never grants table access or bypasses RLS.
export function createSupplierDirectoryService({ authService }) {
  if (typeof authService?.authenticate !== 'function') throw new TypeError('authService.authenticate é obrigatório');
  return {
    async search(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input) ||
          Object.keys(input).some(k => !['accessToken', 'tenantId', 'area', 'term', 'page'].includes(k)) ||
          typeof input.tenantId !== 'string' || !uuid.test(input.tenantId) ||
          !['central', 'industrial'].includes(input.area) || typeof input.term !== 'string' ||
          input.term.length > 80 || input.term.includes('\0') || !Number.isSafeInteger(input.page) || input.page < 1 || input.page > 400) throw bad();
      if (typeof input.accessToken !== 'string' || !input.accessToken) throw new ApiError(401, 'invalid_session', 'Entre novamente.');
      const tenantId = input.tenantId.toLowerCase();
      const term = input.term.normalize('NFKC').trim();
      if (term.length > 80) throw bad();
      return authService.authenticate(input.accessToken, async ({ client, account }) => {
        await client.query('set local search_path = pg_catalog');
        await guardContext(client);
        const { rows: [s] } = await client.query(`select current_user='anjolav_api' as api,
          current_database() ~ '^anjolav_acl_clone_[a-z0-9_]+$' as clone,
          coalesce(row_security_active(to_regclass('public.fornecedores')),false) as rls,
          auth.uid()=$1::uuid as actor, private.current_tenant_id()=$2::uuid as tenant,
          private.has_any_module_access(array['produtos']::text[]) as module,
          private.can_access_area($3::text) as area`, [account.id, tenantId, input.area]);
        if (s?.api !== true || s.clone !== true || s.rls !== true) throw unavailable();
        if (s.actor !== true || s.tenant !== true || s.module !== true || s.area !== true) throw denied();
        // Include tenant and permission checks in the data statement too. Search is literal, not LIKE syntax.
        const { rows } = await client.query(`select f.id,f.nome,f.categoria,f.telefone,f.email,f.ativo
          from public.fornecedores f
          where f.tenant_id=$1::uuid and f.tenant_id=private.current_tenant_id()
            and auth.uid()=$2::uuid and private.has_any_module_access(array['produtos']::text[])
            and private.can_access_area($3::text)
            and ($4::text='' or strpos(lower(f.nome),lower($4::text))>0)
          order by lower(f.nome),f.id limit 26 offset $5::integer`,
        [tenantId, account.id, input.area, term, (input.page - 1) * 25]);
        return { items: rows.slice(0, 25), page: input.page, hasNext: rows.length > 25 };
      }, { readOnly: true });
    },
  };
}
