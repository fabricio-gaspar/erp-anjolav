import { ApiError } from "./auth-service.mjs";

// These reads deliberately rely on the caller's RLS-bound role. They do not
// grant access to tables or release any security function from quarantine.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// ERP customer-directory access is narrower than the counter's search policy.
const MODULES = ["clientes"];
const bad = () => new ApiError(400, "invalid_request", "Referência do cliente inválida.");
const forbidden = () => new ApiError(403, "customer_forbidden", "Sem acesso à empresa ou operação.");
const missing = () => new ApiError(404, "customer_not_found", "Cliente indisponível.");
const unavailable = () => new ApiError(503, "customer_security_unavailable", "Segurança da consulta indisponível.");

function validate(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some((key) => !["accessToken", "tenantId", "area", "customerId"].includes(key))) throw bad();
  if (typeof input.accessToken !== "string" || !input.accessToken) throw new ApiError(401, "invalid_session", "Entre novamente.");
  if (typeof input.tenantId !== "string" || !UUID.test(input.tenantId) ||
      typeof input.customerId !== "string" || !UUID.test(input.customerId) ||
      !["residencial", "industrial"].includes(input.area)) throw bad();
  return { ...input, tenantId: input.tenantId.toLowerCase(), customerId: input.customerId.toLowerCase() };
}

export function createCustomerDetailService({ authService } = {}) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate é obrigatório");

  async function directory(input = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).some((key) => !["accessToken", "tenantId", "area", "term"].includes(key)) ||
        typeof input.accessToken !== "string" || !input.accessToken ||
        typeof input.tenantId !== "string" || !UUID.test(input.tenantId) ||
        !["residencial", "industrial"].includes(input.area) || typeof input.term !== "string" ||
        input.term.length > 2048 || input.term.includes("\0")) throw bad();
    const tenantId = input.tenantId.toLowerCase();
    return authService.authenticate(input.accessToken, async ({ account, client }) => {
      const { rows: [security] } = await client.query(`select current_user='anjolav_api' as api,
        coalesce((select not (rolsuper or rolbypassrls) from pg_roles where rolname=current_user),false) as restricted,
        row_security_active(to_regclass('public.clientes')) as clientes_rls,
        row_security_active(to_regclass('private.pdv_cliente_termos')) as termos_rls,
        coalesce((select not p.prosecdef from pg_proc p where p.oid=to_regprocedure('public.buscar_clientes_pdv(uuid,text,text)')),false) as invoker,
        auth.uid()=$1::uuid as actor, private.current_tenant_id()=$2::uuid as tenant,
        private.has_any_module_access($3::text[]) as module, private.can_access_area($4::text) as area`,
      [account.id, tenantId, MODULES, input.area]);
      if (security?.api !== true || security.restricted !== true || security.clientes_rls !== true ||
          security.termos_rls !== true || security.invoker !== true) throw unavailable();
      if (security.actor !== true || security.tenant !== true || security.module !== true || security.area !== true) throw forbidden();
      const { rows } = await client.query(`select result.id,result.razao_social,result.nome_fantasia,result.cpf_cnpj,result.telefone,result.email
        from public.buscar_clientes_pdv($1::uuid,$2::text,$3::text) with ordinality
          as result(id,razao_social,nome_fantasia,cpf_cnpj,telefone,email,ord)
        join public.clientes c on c.id=result.id and c.tenant_id=$1::uuid
        where c.tenant_id=(select private.current_tenant_id()) and c.ativo and private.can_access_area(c.classificacao)
          and (($2='industrial' and c.classificacao='industrial') or
               ($2='residencial' and c.classificacao in ('domestico','residencial')))
        order by result.ord`, [tenantId, input.area, input.term]);
      return { items: rows };
    }, { readOnly: true });
  }

  async function run(input, withAddresses) {
    const args = validate(input);
    return authService.authenticate(args.accessToken, async ({ account, client }) => {
      const { rows: [security] } = await client.query(`select
        current_user='anjolav_api' as api,
        coalesce((select not (rolsuper or rolbypassrls) from pg_roles where rolname=current_user),false) as restricted,
        row_security_active(to_regclass('public.clientes')) as clientes_rls,
        case when $4::boolean then row_security_active(to_regclass('public.enderecos_clientes')) else true end as enderecos_rls,
        auth.uid()=$1::uuid as actor, private.current_tenant_id()=$2::uuid as tenant,
        private.has_any_module_access($3::text[]) as module, private.can_access_area($5::text) as area`,
      [account.id, args.tenantId, MODULES, withAddresses, args.area]);
      if (security?.api !== true || security.restricted !== true || security.clientes_rls !== true || security.enderecos_rls !== true) throw unavailable();
      if (security.actor !== true || security.tenant !== true || security.module !== true || security.area !== true) throw forbidden();
      const { rows } = await client.query(`select c.id,c.razao_social,c.nome_fantasia,c.cpf_cnpj,c.tipo_pessoa,
          c.classificacao,c.ativo,c.telefone,c.telefone2,c.email,c.contato,c.tabela_preco_tipo,c.whatsapp_opt_out
        from public.clientes c where c.id=$1::uuid and c.tenant_id=$2::uuid
          and c.tenant_id=(select private.current_tenant_id()) and private.can_access_area(c.classificacao)
          and (($3='industrial' and c.classificacao='industrial') or
               ($3='residencial' and c.classificacao in ('domestico','residencial')))
        limit 2`, [args.customerId, args.tenantId, args.area]);
      if (rows.length !== 1) throw missing();
      if (!withAddresses) return { customer: rows[0] };
      // The tenant/client index supports the bounded lookup; RLS on both
      // tables remains active and all tenant predicates are repeated here.
      const result = await client.query(`select e.id,e.tipo,e.nome,e.cep,e.logradouro,e.numero,e.complemento,
          e.bairro,e.cidade,e.uf,e.pais,e.latitude,e.longitude,e.instrucoes,e.principal,e.ativo
        from public.enderecos_clientes e join public.clientes c on c.id=e.cliente_id and c.tenant_id=e.tenant_id
        where e.cliente_id=$1::uuid and e.tenant_id=$2::uuid and e.tenant_id=(select private.current_tenant_id())
          and private.can_access_area(c.classificacao)
          and (($3='industrial' and c.classificacao='industrial') or
               ($3='residencial' and c.classificacao in ('domestico','residencial')))
        order by e.ativo desc,e.principal desc,e.updated_at desc,e.id limit 101`,
      [args.customerId, args.tenantId, args.area]);
      return { items: result.rows.slice(0,100), hasMore: result.rows.length>100 };
    }, { readOnly: true });
  }
  return Object.freeze({ directory, get: (input) => run(input, false), addresses: (input) => run(input, true) });
}
