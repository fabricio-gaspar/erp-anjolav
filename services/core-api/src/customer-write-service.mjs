import { ApiError } from "./auth-service.mjs";
import { guardContext } from "./pdv-service.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Remains false until a clone-specific review pins trigger bodies, owners and dependencies.
const TRIGGER_AUDIT_COMPLETE = false;
const UFS = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));
const invalid = () => new ApiError(400, "invalid_customer_input", "Dados de cliente ou endereço inválidos.");
const forbidden = () => new ApiError(403, "customer_forbidden", "Sem acesso à empresa ou operação.");
const unavailable = () => new ApiError(503, "customer_write_security_unavailable", "Escrita de clientes indisponível neste ambiente.");
const missing = () => new ApiError(404, "customer_not_found", "Cliente ou endereço indisponível.");
const object = value => value && typeof value === "object" && !Array.isArray(value);
function exact(value, keys) { if (!object(value) || Object.keys(value).some(k => !keys.includes(k))) throw invalid(); }
function id(value) { if (typeof value !== "string" || !UUID.test(value)) throw invalid(); return value.toLowerCase(); }
function str(value, max, required = false) {
  if (typeof value !== "string" || value.includes("\0") || value.length > max) throw invalid();
  const result = value.trim(); if (required && !result) throw invalid(); return result || null;
}
function common(input, allowed) {
  exact(input, ["accessToken", "tenantId", "area", ...allowed]);
  if (typeof input.accessToken !== "string" || !input.accessToken) throw new ApiError(401, "invalid_session", "Entre novamente.");
  if (!["residencial", "industrial"].includes(input.area)) throw invalid();
  return { accessToken: input.accessToken, tenantId: id(input.tenantId), area: input.area };
}
function validDocument(value, type) {
  if (!value) return true;
  const digits = value.replace(/\D/g, "");
  const expected = type === "cpf" ? 11 : 14;
  if (digits.length !== expected || /^(\d)\1+$/.test(digits)) return false;
  const calc = (prefix, weights) => { const rem = [...prefix].reduce((sum, d, i) => sum + Number(d) * weights[i], 0) % 11; return rem < 2 ? 0 : 11 - rem; };
  if (type === "cpf") return calc(digits.slice(0,9), [10,9,8,7,6,5,4,3,2]) === Number(digits[9]) &&
    calc(digits.slice(0,10), [11,10,9,8,7,6,5,4,3,2]) === Number(digits[10]);
  return calc(digits.slice(0,12), [5,4,3,2,9,8,7,6,5,4,3,2]) === Number(digits[12]) &&
    calc(digits.slice(0,13), [6,5,4,3,2,9,8,7,6,5,4,3,2]) === Number(digits[13]);
}
function identity(value, area) {
  const fields = ["clientId","personType","classification","document","legalName","tradeName","email","phone","secondaryPhone","contact","stateRegistration","municipalRegistration","taxRegime","notes"];
  exact(value, fields);
  if (!["cpf","cnpj"].includes(value.personType) || !["domestico","residencial","industrial"].includes(value.classification) ||
      (area === "industrial" ? value.classification !== "industrial" : value.classification === "industrial")) throw invalid();
  const document = str(value.document, 25); if (!validDocument(document, value.personType)) throw invalid();
  const legalName = str(value.legalName, 160, true); if (legalName.length < 2) throw invalid();
  const email = str(value.email, 254); if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw invalid();
  const phone = str(value.phone, 25), secondaryPhone = str(value.secondaryPhone, 25);
  for (const phoneValue of [phone,secondaryPhone]) if (phoneValue) {
    let digits = phoneValue.replace(/\D/g, "");
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) digits = digits.slice(2);
    if (![10,11].includes(digits.length)) throw invalid();
  }
  return { id: value.clientId ? id(value.clientId) : null, personType: value.personType,
    classification: area === "industrial" ? "industrial" : "domestico", document, legalName,
    tradeName: str(value.tradeName,160), email, phone, secondaryPhone, contact: str(value.contact,160),
    stateRegistration: str(value.stateRegistration,40), municipalRegistration: str(value.municipalRegistration,40),
    taxRegime: str(value.taxRegime,80), notes: str(value.notes,4000) };
}
function address(value, customerId) {
  exact(value,["id","clientId","type","name","postalCode","street","number","complement","neighborhood","city","state","country","latitude","longitude","primary","instructions"]);
  if (id(value.clientId) !== customerId || !["principal","coleta","entrega","faturamento","outro"].includes(value.type) ||
      typeof value.primary !== "boolean" || typeof value.state !== "string" || !UFS.has(value.state)) throw invalid();
  const postalCode = str(value.postalCode,9); if (postalCode && !/^\d{5}-?\d{3}$/.test(postalCode)) throw invalid();
  for (const [coordinate, max] of [[value.latitude,90],[value.longitude,180]]) if (coordinate !== null && (typeof coordinate !== "number" || !Number.isFinite(coordinate) || Math.abs(coordinate)>max)) throw invalid();
  if ((value.latitude === null) !== (value.longitude === null)) throw invalid();
  return { id: value.id ? id(value.id) : null, type:value.type, name:str(value.name,80), postalCode,
    street:str(value.street,200,true), number:str(value.number,30), complement:str(value.complement,120),
    neighborhood:str(value.neighborhood,120), city:str(value.city,120,true), state:value.state,
    country:str(value.country,80,true), latitude:value.latitude, longitude:value.longitude,
    primary:value.primary, instructions:str(value.instructions,500) };
}

export function createCustomerWriteService({ authService }) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate obrigatório");
  async function scoped(scope, tables, action, readOnly = false) {
    return authService.authenticate(scope.accessToken, async ({ account, client }) => {
      await client.query("set local search_path = pg_catalog");
      await guardContext(client);
      const { rows: [s] } = await client.query(`select current_database() ~ '^anjolav_acl_clone_[a-z0-9_]+$' as clone,
        current_user='anjolav_api' as api, coalesce((select not (rolsuper or rolbypassrls) from pg_roles where rolname=current_user),false) as restricted,
        auth.uid()=$1::uuid as actor, private.current_tenant_id()=$2::uuid as tenant,
        private.has_any_module_access(array['clientes']::text[]) as module, private.can_access_area($3::text) as area,
        coalesce((select bool_and(coalesce(row_security_active(to_regclass(t)),false)) from unnest($4::text[]) t),false) as rls,
        not exists(select 1 from pg_trigger t join pg_proc p on p.oid=t.tgfoid
          where t.tgrelid=any(array(select to_regclass(x) from unnest($4::text[]) x)) and not t.tgisinternal and t.tgenabled <> 'D' and p.prosecdef) as triggers_safe`,
      [account.id, scope.tenantId, scope.area, tables]);
      // The current checkout has SECURITY DEFINER triggers. Until their owners,
      // dependencies and exact bodies are reviewed in the clone, refuse writes.
      if (s?.clone !== true || s.api !== true || s.restricted !== true || s.rls !== true) throw unavailable();
      // Direct SELECTs remain RLS-bound; writes still require the trigger audit.
      if (!readOnly && (!TRIGGER_AUDIT_COMPLETE || s.triggers_safe !== true)) throw unavailable();
      if (s.actor !== true || s.tenant !== true || s.module !== true || s.area !== true) throw forbidden();
      return action(client);
    }, { readOnly });
  }
  async function saveCustomer(input) {
    const scope = common(input,["identity"]), data = identity(input.identity,scope.area);
    return scoped(scope,["public.clientes"],async client => {
      const values = [scope.tenantId,data.personType,data.classification,data.document,data.legalName,data.tradeName,data.email,data.phone,data.secondaryPhone,data.contact,data.stateRegistration,data.municipalRegistration,data.taxRegime,data.notes];
      let result;
      if (!data.id) result = await client.query(`insert into public.clientes(tenant_id,tipo_pessoa,classificacao,cpf_cnpj,razao_social,nome_fantasia,email,telefone,telefone2,contato,inscricao_estadual,inscricao_municipal,regime_tributario,observacoes)
        select $1::uuid,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14
        where $1::uuid=private.current_tenant_id() and private.has_any_module_access(array['clientes']::text[])
          and private.can_access_area($3::text) returning id,tipo_pessoa,classificacao,cpf_cnpj,razao_social,nome_fantasia,email,telefone,telefone2,contato,inscricao_estadual,inscricao_municipal,regime_tributario,observacoes,tabela_preco_tipo,ativo,created_at,updated_at`,values);
      else result = await client.query(`update public.clientes set tipo_pessoa=$2,cpf_cnpj=$4,razao_social=$5,nome_fantasia=$6,email=$7,telefone=$8,telefone2=$9,contato=$10,inscricao_estadual=$11,inscricao_municipal=$12,regime_tributario=$13,observacoes=$14,updated_at=now()
        where tenant_id=$1::uuid and id=$15::uuid and tenant_id=private.current_tenant_id() and ativo
          and (($3='industrial' and classificacao='industrial') or ($3='domestico' and classificacao in ('domestico','residencial'))) and private.can_access_area(classificacao)
          and private.has_any_module_access(array['clientes']::text[]) returning id,tipo_pessoa,classificacao,cpf_cnpj,razao_social,nome_fantasia,email,telefone,telefone2,contato,inscricao_estadual,inscricao_municipal,regime_tributario,observacoes,tabela_preco_tipo,ativo,created_at,updated_at`,[...values,data.id]);
      if (result.rows.length !== 1) throw missing();
      return { customer: result.rows[0] };
    });
  }
  async function saveAddress(input) {
    const scope = common(input,["customerId","address"]), customerId = id(input.customerId), data = address(input.address,customerId);
    return scoped(scope,["public.clientes","public.enderecos_clientes"],async client => {
      const parent = await client.query(`select id from public.clientes where id=$1::uuid and tenant_id=$2::uuid
        and tenant_id=private.current_tenant_id() and ativo and private.can_access_area(classificacao)
        and (($3='industrial' and classificacao='industrial') or ($3='residencial' and classificacao in ('domestico','residencial'))) for update`,[customerId,scope.tenantId,scope.area]);
      if (parent.rows.length !== 1) throw missing();
      if (data.primary) await client.query(`update public.enderecos_clientes set principal=false,updated_at=now()
        where cliente_id=$1::uuid and tenant_id=$2::uuid and tenant_id=private.current_tenant_id()
          and private.has_any_module_access(array['clientes']::text[]) and principal and ($3::uuid is null or id<>$3::uuid)`,[customerId,scope.tenantId,data.id]);
      const args = [scope.tenantId,customerId,data.type,data.name,data.postalCode,data.street,data.number,data.complement,data.neighborhood,data.city,data.state,data.country,data.latitude,data.longitude,data.primary,data.instructions];
      let result;
      if (!data.id) result = await client.query(`insert into public.enderecos_clientes(tenant_id,cliente_id,tipo,nome,cep,logradouro,numero,complemento,bairro,cidade,uf,pais,latitude,longitude,principal,instrucoes)
        select $1::uuid,c.id,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16 from public.clientes c
        where c.id=$2::uuid and c.tenant_id=$1::uuid and c.tenant_id=private.current_tenant_id() and c.ativo
          and private.can_access_area(c.classificacao) and private.has_any_module_access(array['clientes']::text[])
          and (($17='industrial' and c.classificacao='industrial') or ($17='residencial' and c.classificacao in ('domestico','residencial'))) returning id,cliente_id,tipo,nome,cep,logradouro,numero,complemento,bairro,cidade,uf,pais,latitude,longitude,instrucoes,principal,ativo,created_at,updated_at`,[...args,scope.area]);
      else result = await client.query(`update public.enderecos_clientes set tipo=$3,nome=$4,cep=$5,logradouro=$6,numero=$7,complemento=$8,bairro=$9,cidade=$10,uf=$11,pais=$12,latitude=$13,longitude=$14,principal=$15,instrucoes=$16,updated_at=now()
        where tenant_id=$1::uuid and cliente_id=$2::uuid and id=$17::uuid and ativo
          and tenant_id=private.current_tenant_id() and private.has_any_module_access(array['clientes']::text[])
          and exists (select 1 from public.clientes c where c.id=$2::uuid and c.tenant_id=$1::uuid and c.ativo
            and private.can_access_area(c.classificacao) and (($18='industrial' and c.classificacao='industrial') or ($18='residencial' and c.classificacao in ('domestico','residencial')))) returning id,cliente_id,tipo,nome,cep,logradouro,numero,complemento,bairro,cidade,uf,pais,latitude,longitude,instrucoes,principal,ativo,created_at,updated_at`,[...args,data.id,scope.area]);
      if (result.rows.length !== 1) throw missing();
      return { address: result.rows[0] };
    });
  }
  async function getCustomer(input) {
    const scope = common(input,["customerId"]), customerId = id(input.customerId);
    return scoped(scope,["public.clientes"],async client => {
      const { rows } = await client.query(`select id,tipo_pessoa,classificacao,cpf_cnpj,razao_social,nome_fantasia,email,telefone,telefone2,contato,inscricao_estadual,inscricao_municipal,regime_tributario,observacoes,tabela_preco_tipo,ativo,created_at,updated_at
        from public.clientes where id=$1::uuid and tenant_id=$2::uuid and tenant_id=private.current_tenant_id()
          and private.can_access_area(classificacao) and (($3='industrial' and classificacao='industrial') or ($3='residencial' and classificacao in ('domestico','residencial'))) limit 2`,[customerId,scope.tenantId,scope.area]);
      if (rows.length !== 1) throw missing(); return { customer: rows[0] };
    },true);
  }
  async function getAddresses(input) {
    const scope = common(input,["customerId"]), customerId = id(input.customerId);
    return scoped(scope,["public.clientes","public.enderecos_clientes"],async client => {
      const { rows } = await client.query(`select e.id,e.cliente_id,e.tipo,e.nome,e.cep,e.logradouro,e.numero,e.complemento,e.bairro,e.cidade,e.uf,e.pais,e.latitude,e.longitude,e.instrucoes,e.principal,e.ativo,e.created_at,e.updated_at
        from public.enderecos_clientes e join public.clientes c on c.id=e.cliente_id and c.tenant_id=e.tenant_id
        where c.id=$1::uuid and c.tenant_id=$2::uuid and c.tenant_id=private.current_tenant_id() and private.can_access_area(c.classificacao)
          and (($3='industrial' and c.classificacao='industrial') or ($3='residencial' and c.classificacao in ('domestico','residencial')))
        order by e.ativo desc,e.principal desc,e.updated_at desc,e.id limit 101`,[customerId,scope.tenantId,scope.area]);
      if (rows.length>100) throw new ApiError(409,"address_limit","Endereços excedem o limite de edição.");
      return { items: rows };
    },true);
  }
  async function review(input) {
    const scope = common(input,["identity"]), data = identity(input.identity,scope.area);
    return scoped(scope,["public.clientes"],async client => {
      // Pure RLS-bound SELECT. No quarantined legacy function is called.
      // Final cross-area uniqueness still belongs to audited database constraints/triggers.
      const result = await client.query(`with raw as (
        select regexp_replace(coalesce($3::text,''),'[^0-9]','','g') as doc,
          lower(btrim(coalesce($4::text,''))) as email,
          regexp_replace(coalesce($5::text,''),'[^0-9]','','g') as phone1,
          regexp_replace(coalesce($6::text,''),'[^0-9]','','g') as phone2,
          regexp_replace(translate(lower(btrim(coalesce($7::text,''))),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc'),'[[:space:]]+',' ','g') as name
      ), input as (select doc,email,name,
        case when length(phone1) in (12,13) and left(phone1,2)='55' then substring(phone1 from 3) else phone1 end as phone1,
        case when length(phone2) in (12,13) and left(phone2,2)='55' then substring(phone2 from 3) else phone2 end as phone2 from raw)
      select c.id,c.razao_social as name,c.classificacao as classification,c.ativo as active,
        case when c.cpf_cnpj is not null then '***'||right(regexp_replace(c.cpf_cnpj,'[^0-9]','','g'),4) end as "maskedDocument",
        case when c.telefone is not null then '***'||right(regexp_replace(c.telefone,'[^0-9]','','g'),4) end as "maskedPhone",
        case when c.email is not null then left(c.email,1)||'***'||substring(c.email from position('@' in c.email)) end as "maskedEmail",
        (i.doc<>'' and keys.doc=i.doc) as "documentConflict",
        array_remove(array[case when i.doc<>'' and keys.doc=i.doc then 'document' end,
          case when i.email<>'' and keys.email=i.email then 'email' end,
          case when (i.phone1<>'' and i.phone1 in (keys.phone1,keys.phone2)) or (i.phone2<>'' and i.phone2 in (keys.phone1,keys.phone2)) then 'phone' end,
          case when length(i.name)>=5 and keys.name=i.name then 'name' end],null)::text[] as matches
      from public.clientes c cross join input i
      cross join lateral (select regexp_replace(coalesce(c.cpf_cnpj,''),'[^0-9]','','g') as doc,
        lower(btrim(coalesce(c.email,''))) as email,
        regexp_replace(translate(lower(btrim(coalesce(c.razao_social,''))),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc'),'[[:space:]]+',' ','g') as name,
        regexp_replace(coalesce(c.telefone,''),'[^0-9]','','g') as p1,
        regexp_replace(coalesce(c.telefone2,''),'[^0-9]','','g') as p2) base
      cross join lateral (select base.doc,base.email,base.name,
        case when length(base.p1) in (12,13) and left(base.p1,2)='55' then substring(base.p1 from 3) else base.p1 end as phone1,
        case when length(base.p2) in (12,13) and left(base.p2,2)='55' then substring(base.p2 from 3) else base.p2 end as phone2) keys
      where c.tenant_id=$1::uuid and c.tenant_id=private.current_tenant_id() and private.can_access_area(c.classificacao)
        and private.has_any_module_access(array['clientes']::text[]) and ($2::uuid is null or c.id<>$2::uuid)
        and (($8='industrial' and c.classificacao='industrial') or ($8='residencial' and c.classificacao in ('domestico','residencial')))
        and ((i.doc<>'' and keys.doc=i.doc) or (i.email<>'' and keys.email=i.email)
          or (i.phone1<>'' and i.phone1 in (keys.phone1,keys.phone2)) or (i.phone2<>'' and i.phone2 in (keys.phone1,keys.phone2))
          or (length(i.name)>=5 and keys.name=i.name))
      order by c.razao_social,c.id limit 51`,
      [scope.tenantId,data.id,data.document,data.email,data.phone,data.secondaryPhone,data.legalName,scope.area]);
      if (result.rows.length>50) throw new ApiError(409,"customer_review_limit","Refine os dados para revisar duplicidades.");
      return { items: result.rows };
    },true);
  }
  return Object.freeze({ saveCustomer, saveAddress, getCustomer, getAddresses, review });
}
