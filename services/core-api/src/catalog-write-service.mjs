import { ApiError } from "./auth-service.mjs";
import { guardContext } from "./pdv-service.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const invalid = () => new ApiError(400, "invalid_catalog_input", "Dados de produto inválidos.");
const unavailable = () => new ApiError(503, "catalog_write_security_unavailable", "Escrita de catálogo indisponível neste ambiente.");
const forbidden = () => new ApiError(403, "catalog_forbidden", "Sem acesso ao catálogo nesta empresa e área.");
const missing = () => new ApiError(404, "catalog_item_not_found", "Produto indisponível.");
// No audited catalog ACL/trigger contract has been supplied for the restored
// database. Keep writes closed even if someone creates a same-named function.
const CATALOG_SECURITY_REVIEWED = false;
const FIELDS = ["nome", "codigo", "descricao", "preco", "tabelas_preco", "unidade", "unidade_negocio", "categoria", "porte", "status", "peso_medio_kg", "tempo_processo_min", "processo_lavagem", "temperatura_maxima", "requer_secadora", "cor", "composicao", "instrucoes_especiais"];
const TEXT_FIELDS = ["codigo", "descricao", "unidade", "categoria", "processo_lavagem", "cor", "composicao", "instrucoes_especiais"];
const OUTPUT = `id,nome,codigo,descricao,preco::text as preco,tabelas_preco,unidade,unidade_negocio,categoria,porte,status,peso_medio_kg,tempo_processo_min,processo_lavagem,temperatura_maxima,requer_secadora,cor,composicao,instrucoes_especiais,created_at,updated_at`;
function id(value) { if (typeof value !== "string" || !UUID.test(value)) throw invalid(); return value.toLowerCase(); }
function scope(input, keys) {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(k => !["accessToken","tenantId","area",...keys].includes(k))) throw invalid();
  if (typeof input.accessToken !== "string" || !input.accessToken) throw new ApiError(401,"invalid_session","Entre novamente.");
  if (!["central","industrial","residencial"].includes(input.area)) throw invalid();
  return { accessToken: input.accessToken, tenantId: id(input.tenantId), area: input.area };
}
function product(data, area) {
  if (!data || typeof data !== "object" || Array.isArray(data) || Object.keys(data).some(k => !FIELDS.includes(k)) || FIELDS.some(k => !(k in data))) throw invalid();
  if (typeof data.nome !== "string" || !data.nome.trim() || data.nome.length > 160 || data.nome.includes("\0")) throw invalid();
  for (const field of TEXT_FIELDS) if (data[field] !== null && (typeof data[field] !== "string" || data[field].includes("\0") || data[field].length > (field === "instrucoes_especiais" || field === "descricao" ? 4000 : 160))) throw invalid();
  if (!["ID1","ID2","ambos"].includes(data.unidade_negocio) || (area === "industrial" && data.unidade_negocio === "ID2") || (area === "residencial" && data.unidade_negocio === "ID1")) throw invalid();
  if (!["ativo","inativo"].includes(data.status) || ![null,"pequeno","medio","grande"].includes(data.porte) || !Array.isArray(data.tabelas_preco) || !data.tabelas_preco.length || data.tabelas_preco.length > 3 || new Set(data.tabelas_preco).size !== data.tabelas_preco.length || !data.tabelas_preco.every(v => ["padrao","personalizada","cesto"].includes(v))) throw invalid();
  if (typeof data.preco !== "number" || !Number.isFinite(data.preco) || data.preco < 0 || data.preco > 100000000) throw invalid();
  for (const field of ["peso_medio_kg", "tempo_processo_min", "temperatura_maxima"]) if (data[field] !== null && (typeof data[field] !== "number" || !Number.isFinite(data[field]) || data[field] < 0 || data[field] > 1000000)) throw invalid();
  if (data.requer_secadora !== null && typeof data.requer_secadora !== "boolean") throw invalid();
  return { ...data, nome: data.nome.trim() };
}
export function createCatalogWriteService({ authService }) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate obrigatório");
  async function scoped(s, operation) {
    if (!CATALOG_SECURITY_REVIEWED) throw unavailable();
    return authService.authenticate(s.accessToken, async ({ client, account }) => {
      await client.query("set local search_path = pg_catalog");
      const { rows: [state] } = await client.query(`select current_database() ~ '^anjolav_acl_clone_[a-z0-9_]+$' as clone,
        current_user='anjolav_api' as api,
        coalesce((select not (rolsuper or rolbypassrls) from pg_roles where rolname=current_user),false) as restricted,
        coalesce(row_security_active(to_regclass('public.produtos')),false) as rls,
        to_regprocedure('private.catalog_write_ready_dev()') is not null as installed`);
      if (state?.clone !== true || state.api !== true || state.restricted !== true || state.rls !== true || state.installed !== true) throw unavailable();
      await guardContext(client);
      const { rows: [ready] } = await client.query("select private.catalog_write_ready_dev() as ok");
      if (ready?.ok !== true) throw unavailable();
      const { rows: [access] } = await client.query(`select auth.uid()=$1::uuid as actor, private.current_tenant_id()=$2::uuid as tenant,
        private.has_any_module_access(array['produtos']::text[]) as module, private.can_access_area($3::text) as area`, [account.id,s.tenantId,s.area]);
      if (access?.actor !== true || access.tenant !== true || access.module !== true || access.area !== true) throw forbidden();
      try { return await operation(client, account.id); }
      catch (error) {
        if (error.code === "23505") throw new ApiError(409,"catalog_conflict","Código já utilizado nesta empresa.");
        if (["22023","23502","23514"].includes(error.code)) throw invalid();
        if (error.code === "42501") throw forbidden();
        throw error;
      }
    });
  }
  const rowScope = `tenant_id=$1::uuid and tenant_id=private.current_tenant_id() and auth.uid()=$2::uuid
    and private.has_any_module_access(array['produtos']::text[]) and private.can_access_area($3::text)
    and (($3='industrial' and unidade_negocio in ('ID1','ambos')) or ($3='residencial' and unidade_negocio in ('ID2','ambos')) or ($3='central' and unidade_negocio in ('ID1','ID2','ambos')))`;
  async function save(input) {
    const s = scope(input,["product","productId"]), data = product(input.product,s.area), productId = input.productId === undefined ? null : id(input.productId);
    return scoped(s, async (client, actor) => {
      const values = FIELDS.map(field => data[field]);
      const result = productId
        ? await client.query(`update public.produtos set ${FIELDS.map((field,i) => `${field}=$${i+5}`).join(",")} where ${rowScope} and id=$4::uuid returning ${OUTPUT}`, [s.tenantId,actor,s.area,productId,...values])
        : await client.query(`insert into public.produtos (tenant_id,${FIELDS.join(",")}) select $1::uuid,${FIELDS.map((_,i) => `$${i+4}`).join(",")} where auth.uid()=$2::uuid and private.current_tenant_id()=$1::uuid and private.has_any_module_access(array['produtos']::text[]) and private.can_access_area($3::text) returning ${OUTPUT}`, [s.tenantId,actor,s.area,...values]);
      if (result.rows?.length !== 1) throw missing();
      return { product: result.rows[0] };
    });
  }
  async function status(input) {
    const s = scope(input,["productId","status"]), productId = id(input.productId);
    if (!["ativo","inativo"].includes(input.status)) throw invalid();
    return scoped(s, async (client, actor) => {
      const result = await client.query(`update public.produtos set status=$5 where ${rowScope} and id=$4::uuid returning ${OUTPUT}`,[s.tenantId,actor,s.area,productId,input.status]);
      if (result.rows?.length !== 1) throw missing();
      return { product: result.rows[0] };
    });
  }
  return Object.freeze({ save, status });
}
