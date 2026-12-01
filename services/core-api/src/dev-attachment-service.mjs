import { createHash, randomUUID } from "node:crypto";
import { ApiError } from "./auth-service.mjs";
import { guardContext } from "./pdv-service.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CATEGORIES = ["recebimento", "avaria", "qualidade", "documento", "outro"];
const MAX = 8 * 1024 * 1024;
const bad = () => new ApiError(400, "invalid_attachment", "Dados do anexo inválidos.");
const denied = () => new ApiError(403, "attachment_forbidden", "Anexo ou pedido indisponível.");
const unavailable = () => new ApiError(503, "attachment_security_unavailable", "Segurança de anexos indisponível.");
const conflict = () => new ApiError(409, "attachment_conflict", "Chave de anexo já utilizada com outros dados.");
function keys(x, allowed) {
  if (!x || typeof x !== "object" || Array.isArray(x) || Object.keys(x).some(k => !allowed.includes(k))) throw bad();
}
function id(x) { if (typeof x !== "string" || !UUID.test(x)) throw bad(); return x; }
function filename(x) {
  if (typeof x !== "string" || !x || [...x].length > 180 || [...x].some(char => char.charCodeAt(0) <= 0x1f || char.charCodeAt(0) === 0x7f || char === "/" || char === "\\") || x !== x.trim()) throw bad();
  return x;
}
function description(x) {
  if (x == null || x === "") return null;
  if (typeof x !== "string" || x.includes("\0") || [...x].length > 2000) throw bad();
  return x.trim() || null;
}
function decode(x, type) {
  if (typeof x !== "string" || x.length > Math.ceil(MAX / 3) * 4 || x.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(x)) throw bad();
  const bytes = Buffer.from(x, "base64");
  if (!bytes.length || bytes.length > MAX || bytes.toString("base64") !== x) throw bad();
  const valid = type === "application/pdf" ? bytes.subarray(0,5).equals(Buffer.from("%PDF-")) :
    type === "image/jpeg" ? bytes.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff])) :
    type === "image/png" ? bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) :
    type === "image/webp" && bytes.subarray(0,4).toString("ascii") === "RIFF" && bytes.subarray(8,12).toString("ascii") === "WEBP";
  if (!valid) throw bad();
  return bytes;
}
const EXT = Object.freeze({ "application/pdf":"pdf", "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp" });
const hash = x => createHash("sha256").update(x).digest("hex");
const columns = `a.id::text,a.order_id::text as ordem_servico_id,a.category as categoria,a.filename as nome_arquivo,
  a.description as descricao,a.object_path,a.content_type,a.size_bytes,a.created_at`;
const scope = `o.tenant_id=$1::uuid and o.tenant_id=private.current_tenant_id() and o.id=$2::uuid
  and private.has_any_module_access(array['ordens','producao','caixa']::text[])
  and private.can_access_area(case when lower(coalesce(o.origem,'industrial')) in ('residencial','loja') then 'residencial' else 'industrial' end)`;

export function createDevAttachmentService({ authService }) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate é obrigatório");
  async function scoped(input, action, readOnly = true) {
    const tenant = id(input.tenantId), order = id(input.orderId);
    if (typeof input.accessToken !== "string" || !input.accessToken) throw new ApiError(401, "invalid_session", "Sessão indisponível.");
    return authService.authenticate(input.accessToken, async ({ account, client }) => {
      await client.query("set local search_path = pg_catalog");
      await guardContext(client);
      const { rows: [s] } = await client.query(`select current_user='anjolav_api' as api,
        (current_database()='anjolav_dev_proprio' or current_database() ~ '^anjolav_acl_clone_[a-z0-9_]+$') as dev_database,
        auth.uid()=$1::uuid as actor, private.current_tenant_id()=$2::uuid as tenant,
        coalesce(row_security_active(to_regclass('public.ordens_servico')),false) as order_rls,
        coalesce((select count(*)=3 and bool_and(row_security_active(c.oid) and c.relforcerowsecurity
          and not pg_has_role(current_user,c.relowner,'MEMBER')
          and not has_table_privilege(current_user,c.oid,'UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          and not has_any_column_privilege(current_user,c.oid,'UPDATE')
          and (select count(*)=2 and bool_and(p.polpermissive and p.polroles=ARRAY[current_user::regrole::oid]
            and ((p.polcmd='r' and p.polname in ('dev_attachment_read','dev_requests_select','dev_resolutions_select'))
              or (p.polcmd='a' and p.polname in ('dev_attachment_insert','dev_requests_insert','dev_resolutions_insert'))))
            from pg_policy p where p.polrelid=c.oid)
          and not exists(select 1 from aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
            where a.grantee not in (c.relowner, current_user::regrole::oid)
              or (a.grantee=current_user::regrole::oid and (a.is_grantable or a.privilege_type not in ('SELECT','INSERT')))))
          from pg_class c where c.oid in (to_regclass('private.anjolav_dev_order_attachments'),
            to_regclass('private.anjolav_dev_attachment_requests'),to_regclass('private.anjolav_dev_attachment_resolutions'))),false) as file_security`, [account.id,tenant]);
      if (s?.api !== true || s.dev_database !== true || s.order_rls !== true || s.file_security !== true) throw unavailable();
      if (s.actor !== true || s.tenant !== true) throw denied();
      const { rows } = await client.query(`select o.id from public.ordens_servico o where ${scope}`, [tenant,order]);
      if (rows.length !== 1) throw denied();
      return action({ client, account, tenant, order });
    }, { readOnly });
  }
  async function list(input) {
    keys(input,["accessToken","tenantId","orderId"]);
    return scoped(input, async ({ client,tenant,order }) => {
      const { rows } = await client.query(`select ${columns} from private.anjolav_dev_order_attachments a
        join public.ordens_servico o on o.id=a.order_id and o.tenant_id=a.tenant_id
        where ${scope} and a.tenant_id=$1::uuid and a.order_id=$2::uuid
        order by a.created_at desc,a.id desc limit 101`,[tenant,order]);
      if (rows.length>100) throw unavailable();
      return { items: rows };
    });
  }
  async function read(input) {
    keys(input,["accessToken","tenantId","orderId","attachmentId"]);
    const fileId = id(input.attachmentId);
    return scoped(input, async ({ client,tenant,order }) => {
      const { rows } = await client.query(`select a.content,a.sha256 from private.anjolav_dev_order_attachments a
        join public.ordens_servico o on o.id=a.order_id and o.tenant_id=a.tenant_id
        where ${scope} and a.tenant_id=$1::uuid and a.order_id=$2::uuid and a.id=$3::uuid`,[tenant,order,fileId]);
      if (rows.length !== 1) throw denied();
      const data = rows[0].content;
      if (!Buffer.isBuffer(data) || !data.length || data.length>MAX || hash(data)!==rows[0].sha256) throw unavailable();
      return data;
    });
  }
  async function lockOrder(client, tenant, order) {
    await client.query("select pg_advisory_xact_lock(hashtextextended($1::text,0))", [`${tenant}:dev-attachments:${order}`]);
  }
  async function getRequest(client, tenant, order, actor, requestId) {
    const { rows } = await client.query(`select q.request_id::text,r.outcome,r.attachment_id::text
      from private.anjolav_dev_attachment_requests q
      left join private.anjolav_dev_attachment_resolutions r on r.tenant_id=q.tenant_id and r.request_id=q.request_id
      where q.tenant_id=$1::uuid and q.order_id=$2::uuid and q.created_by=$3::uuid and q.request_id=$4::uuid`,
    [tenant,order,actor,requestId]);
    return rows[0] ?? null;
  }
  async function pending(input) {
    keys(input,["accessToken","tenantId","orderId"]);
    return scoped(input, async ({ client,account,tenant,order }) => {
      await lockOrder(client,tenant,order);
      const { rows } = await client.query(`select q.request_id::text from private.anjolav_dev_attachment_requests q
        left join private.anjolav_dev_attachment_resolutions r on r.tenant_id=q.tenant_id and r.request_id=q.request_id
        where q.tenant_id=$1::uuid and q.order_id=$2::uuid and q.created_by=$3::uuid and r.request_id is null
        order by q.created_at,q.request_id limit 2`,[tenant,order,account.id]);
      if (rows.length > 1) throw unavailable();
      return { requestId: rows[0]?.request_id ?? null };
    }, false);
  }
  async function reserve(input) {
    keys(input,["accessToken","tenantId","orderId","requestId"]);
    const requestId=id(input.requestId);
    return scoped(input, async ({ client,account,tenant,order }) => {
      await lockOrder(client,tenant,order);
      const existing=await getRequest(client,tenant,order,account.id,requestId);
      if (existing) { if (existing.outcome) throw conflict(); return { requestId }; }
      const { rows: [state] } = await client.query(`select count(*)::int as total,
        count(*) filter(where r.request_id is null)::int as open
        from private.anjolav_dev_attachment_requests q
        left join private.anjolav_dev_attachment_resolutions r on r.tenant_id=q.tenant_id and r.request_id=q.request_id
        where q.tenant_id=$1::uuid and q.order_id=$2::uuid and q.created_by=$3::uuid`, [tenant,order,account.id]);
      if (state.open !== 0) throw new ApiError(409,"attachment_pending","Há um envio pendente neste pedido.");
      if (state.total >= 500) throw new ApiError(409,"attachment_request_limit","Limite de solicitações atingido.");
      await client.query(`insert into private.anjolav_dev_attachment_requests(tenant_id,order_id,created_by,request_id)
        values ($1::uuid,$2::uuid,$3::uuid,$4::uuid)`,[tenant,order,account.id,requestId]);
      return { requestId };
    }, false);
  }
  async function resolve(input) {
    keys(input,["accessToken","tenantId","orderId","requestId"]);
    const requestId=id(input.requestId);
    return scoped(input, async ({ client,account,tenant,order }) => {
      await lockOrder(client,tenant,order);
      let request=await getRequest(client,tenant,order,account.id,requestId);
      if (!request) {
        // A reserve request may still be in transit. Persisting this tombstone
        // prevents a late reserve/upload from creating an attachment later.
        const { rows: [limit] } = await client.query(`select count(*)::int as total from private.anjolav_dev_attachment_requests
          where tenant_id=$1::uuid and order_id=$2::uuid and created_by=$3::uuid`,[tenant,order,account.id]);
        if (limit.total >= 500) throw new ApiError(409,"attachment_request_limit","Limite de solicitações atingido.");
        await client.query(`insert into private.anjolav_dev_attachment_requests(tenant_id,order_id,created_by,request_id)
          values($1::uuid,$2::uuid,$3::uuid,$4::uuid)`,[tenant,order,account.id,requestId]);
        request={ request_id:requestId, outcome:null, attachment_id:null };
      }
      if (request.outcome) return { outcome:request.outcome, attachmentId:request.attachment_id };
      const { rows } = await client.query(`select id::text from private.anjolav_dev_order_attachments
        where tenant_id=$1::uuid and order_id=$2::uuid and created_by=$3::uuid and request_id=$4::uuid`,
      [tenant,order,account.id,requestId]);
      const attachmentId=rows[0]?.id ?? null, outcome=attachmentId ? "committed" : "cancelled";
      await client.query(`insert into private.anjolav_dev_attachment_resolutions
        (tenant_id,order_id,created_by,request_id,outcome,attachment_id)
        values($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5,$6::uuid)`,[tenant,order,account.id,requestId,outcome,attachmentId]);
      return { outcome, attachmentId };
    }, false);
  }
  async function upload(input) {
    keys(input,["accessToken","tenantId","orderId","requestId","category","filename","description","contentType","data"]);
    const requestId=id(input.requestId), name=filename(input.filename), notes=description(input.description);
    if (!CATEGORIES.includes(input.category) || !Object.hasOwn(EXT,input.contentType)) throw bad();
    const bytes=decode(input.data,input.contentType), sha=hash(bytes);
    const fingerprint=hash(JSON.stringify([input.orderId,input.category,name,notes,input.contentType,sha]));
    return scoped(input, async ({ client,account,tenant,order }) => {
      await lockOrder(client,tenant,order);
      const reservation=await getRequest(client,tenant,order,account.id,requestId);
      if (!reservation || reservation.outcome === "cancelled") throw conflict();
      const { rows: existing } = await client.query(`select a.id::text,a.order_id::text,a.created_by::text,a.request_fingerprint,a.object_path
        from private.anjolav_dev_order_attachments a where a.tenant_id=$1::uuid and a.request_id=$2::uuid`,[tenant,requestId]);
      if (existing.length) {
        const row=existing[0];
        if (row.order_id!==order || row.created_by!==account.id || row.request_fingerprint!==fingerprint) throw conflict();
        return { id:row.id, object_path:row.object_path, idempotent:true };
      }
      if (reservation.outcome) throw conflict();
      const { rows: duplicates } = await client.query(`select 1 from private.anjolav_dev_order_attachments
        where tenant_id=$1::uuid and order_id=$2::uuid and sha256=$3 limit 1`, [tenant,order,sha]);
      if (duplicates.length) throw new ApiError(409,"attachment_duplicate","Este arquivo já foi registrado neste pedido.");
      const { rows: [n] } = await client.query(`select count(*)::int as n,coalesce(sum(size_bytes),0)::bigint as bytes
        from private.anjolav_dev_order_attachments where tenant_id=$1::uuid and order_id=$2::uuid`,[tenant,order]);
      if (n.n>=50 || BigInt(n.bytes)+BigInt(bytes.length)>64n*1024n*1024n)
        throw new ApiError(409,"attachment_limit","Limite de anexos deste pedido atingido.");
      const fileId=randomUUID(), objectPath=`${tenant}/${order}/${input.category}/${fileId}.${EXT[input.contentType]}`;
      const { rows } = await client.query(`insert into private.anjolav_dev_order_attachments
        (id,tenant_id,order_id,created_by,request_id,request_fingerprint,category,filename,description,object_path,content_type,content,sha256)
        select $3::uuid,$1::uuid,$2::uuid,$4::uuid,$5::uuid,$6,$7,$8,$9,$10,$11,$12::bytea,$13
        from public.ordens_servico o where ${scope}
        returning id::text,object_path`,[tenant,order,fileId,account.id,requestId,fingerprint,input.category,name,notes,objectPath,input.contentType,bytes,sha]);
      if (rows.length !== 1) throw denied();
      return { ...rows[0], idempotent:false };
    }, false);
  }
  return Object.freeze({ list,read,pending,reserve,resolve,upload });
}
