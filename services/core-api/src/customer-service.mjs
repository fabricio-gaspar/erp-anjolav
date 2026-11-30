import { ApiError } from "./auth-service.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MODULES = ["clientes", "ordens", "agenda", "faturamento", "caixa", "dashboard", "relatorios"];
const bad = () => new ApiError(400, "invalid_request", "Parâmetros de pesquisa inválidos.");

// Same search and maximum of 20 rows as public.buscar_clientes_pdv. There is
// no pagination: the function owns normalization, matching, ordering and limit.
export function createCustomerService({ authService }) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate é obrigatório");

  async function search(input = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw bad();
    const { accessToken, area, term } = input;
    let { tenantId } = input;
    if (typeof accessToken !== "string" || !accessToken) throw new ApiError(401, "invalid_session", "Sua sessão expirou. Entre novamente.");
    if (typeof tenantId !== "string" || !UUID.test(tenantId) || !["residencial", "industrial"].includes(area) ||
        typeof term !== "string" || term.length > 2048 || term.includes("\0") ||
        Object.hasOwn(input, "limit") || Object.hasOwn(input, "cursor")) throw bad();
    tenantId = tenantId.toLowerCase();

    return authService.authenticate(accessToken, async ({ account, client }) => {
      const { rows: [security] } = await client.query(
        `select current_user = 'anjolav_api' as api_role,
                row_security_active(to_regclass('public.clientes')) as customer_rls,
                row_security_active(to_regclass('private.pdv_cliente_termos')) as terms_rls,
                coalesce((select not p.prosecdef from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.buscar_clientes_pdv(uuid,text,text)')), false) as invoker,
                auth.uid() = $1::uuid as actor,
                private.current_tenant_id() = $2::uuid as tenant,
                private.has_any_module_access($3::text[]) as module,
                private.can_access_area($4::text) as area`,
        [account.id, tenantId, MODULES, area],
      );
      if (security?.api_role !== true || security?.customer_rls !== true || security?.terms_rls !== true || security?.invoker !== true) {
        throw new ApiError(503, "customer_security_unavailable", "Não foi possível verificar a segurança da pesquisa.");
      }
      if (security.actor !== true || security.tenant !== true || security.module !== true || security.area !== true) {
        throw new ApiError(403, "customer_search_forbidden", "Sem acesso à empresa ou operação solicitada.");
      }
      // The indexed invoker function runs under the authenticated transaction.
      // Recheck each result against the current authorization in the same SQL
      // statement; this only looks up the at-most-20 returned customer IDs.
      const { rows } = await client.query(`
        select result.id, result.razao_social, result.nome_fantasia, result.cpf_cnpj, result.telefone, result.email
        from public.buscar_clientes_pdv($1::uuid, $2::text, $3::text) with ordinality
          as result(id, razao_social, nome_fantasia, cpf_cnpj, telefone, email, ord)
        join public.clientes c on c.id = result.id
        where row_security_active(to_regclass('public.clientes'))
          and row_security_active(to_regclass('private.pdv_cliente_termos'))
          and auth.uid() = $4::uuid and c.tenant_id = $1::uuid
          and c.tenant_id = private.current_tenant_id() and c.ativo
          and private.has_any_module_access($5::text[]) and private.can_access_area(c.classificacao)
          and (($2 = 'industrial' and c.classificacao = 'industrial')
            or ($2 = 'residencial' and c.classificacao in ('domestico', 'residencial')))
        order by result.ord`, [tenantId, area, term, account.id, MODULES]);
      return { items: rows };
    }, { readOnly: true });
  }
  return { search };
}
