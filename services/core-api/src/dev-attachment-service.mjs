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
  if (typeof x !== "string" || !x || [...x].length > 180 || /[\x00-\x1f\x7f/\\]/.test(x) || x !== x.trim()) throw bad();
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
  a.description as descricao,a.object_path,a.content_type,octet_length(a.content)::int as size_bytes,a.created_at`;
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
        coalesce(row_security_active(to_regclass('private.anjolav_dev_order_attachments')),false) as file_rls,
        coalesce((select c.relforcerowsecurity and not pg_has_role(current_user,c.relowner,'MEMBER')
          from pg_class c where c.oid=to_regclass('private.anjolav_dev_order_attachments')),false) as owner_safe`, [account.id,tenant]);
      if (s?.api !== true || s.dev_database !== true || s.order_rls !== true || s.file_rls !== true || s.owner_safe !== true) throw unavailable();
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
  async function upload(input) {
    keys(input,["accessToken","tenantId","orderId","requestId","category","filename","description","contentType","data"]);
    const requestId=id(input.requestId), name=filename(input.filename), notes=description(input.description);
    if (!CATEGORIES.includes(input.category) || !Object.hasOwn(EXT,input.contentType)) throw bad();
    const bytes=decode(input.data,input.contentType), sha=hash(bytes);
    const fingerprint=hash(JSON.stringify([input.orderId,input.category,name,notes,input.contentType,sha]));
    return scoped(input, async ({ client,account,tenant,order }) => {
      // Serialize same-order submissions, including retries and quota checks.
      await client.query("select pg_advisory_xact_lock(hashtextextended($1::text,0))", [`${tenant}:dev-attachments:${order}`]);
      await client.query("select pg_advisory_xact_lock(hashtextextended($1::text,0))", [`${tenant}:dev-attachment-key:${requestId}`]);
      const { rows: existing } = await client.query(`select a.id::text,a.order_id::text,a.created_by::text,a.request_fingerprint,a.object_path
        from private.anjolav_dev_order_attachments a where a.tenant_id=$1::uuid and a.request_id=$2::uuid`,[tenant,requestId]);
      if (existing.length) {
        const row=existing[0];
        if (row.order_id!==order || row.created_by!==account.id || row.request_fingerprint!==fingerprint) throw conflict();
        return { id:row.id, object_path:row.object_path, idempotent:true };
      }
      const { rows: [n] } = await client.query(`select count(*)::int as n from private.anjolav_dev_order_attachments
        where tenant_id=$1::uuid and order_id=$2::uuid`,[tenant,order]);
      if (n.n>=100) throw new ApiError(409,"attachment_limit","Limite de anexos deste pedido atingido.");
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
  return Object.freeze({ list,read,upload });
}
