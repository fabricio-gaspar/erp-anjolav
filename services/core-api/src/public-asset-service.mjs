import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { ApiError } from "./auth-service.mjs";
import { guardContext } from "./pdv-service.mjs";
import { MAX_PUBLIC_ASSET_BYTES, PUBLIC_ASSET_ID, publicAssetId, publicAssetImage, publicAssetTenant, parseLegacyPublicAssetUrl } from "./public-assets-common.mjs";

const HASH = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const invalid = () => new Error("Catálogo público inválido.");
const notFound = () => new ApiError(404,"public_asset_not_found","Imagem indisponível.");
const unavailable = () => new ApiError(503,"public_asset_unavailable","Imagem indisponível.");
const exactKeys = (x, names) => x && typeof x === "object" && !Array.isArray(x) && Object.keys(x).length === names.length && names.every(k => Object.hasOwn(x,k));

export async function loadPublicAssetCatalog(manifestPath) {
  if (!path.isAbsolute(manifestPath) || manifestPath.includes("\0") || !constants.O_NOFOLLOW || !constants.O_NONBLOCK ||
      await realpath(manifestPath) !== manifestPath) throw invalid();
  const file = await open(manifestPath,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let data;
  try {
    const before=await file.stat();
    if (!before.isFile() || before.nlink !== 1 || before.uid !== process.getuid() || (before.mode & 0o077) || before.size > 5*1024*1024) throw invalid();
    const bytes=Buffer.alloc(before.size+1); let offset=0;
    while (offset<bytes.length) { const r=await file.read(bytes,offset,bytes.length-offset,offset); if (!r.bytesRead) break; offset+=r.bytesRead; }
    const after=await file.stat();
    if (offset!==before.size || after.size!==before.size || after.ino!==before.ino || after.dev!==before.dev ||
        after.mtimeMs!==before.mtimeMs || after.ctimeMs!==before.ctimeMs || after.uid!==before.uid || after.nlink!==1 || (after.mode&0o077)) throw invalid();
    data=JSON.parse(bytes.subarray(0,offset).toString("utf8"));
  } finally { await file.close(); }
  if (!exactKeys(data,["version","assets"]) || data.version!==1 || !Array.isArray(data.assets) || data.assets.length>5000) throw invalid();
  const map=new Map(), refs=new Set(); let totalBytes=0;
  for (const entry of data.assets) {
    if (!exactKeys(entry,["id","bucket","path","objectId","objectVersion","sizeBytes","sha256","mime"]) ||
        typeof entry.id!=="string" || !PUBLIC_ASSET_ID.test(entry.id) || publicAssetTenant(entry.bucket,entry.path)===null ||
        entry.id!==publicAssetId(entry.bucket,entry.path) || typeof entry.objectId!=="string" || !UUID.test(entry.objectId) ||
        typeof entry.objectVersion!=="string" || !entry.objectVersion || entry.objectVersion.length>256 ||
        !Number.isSafeInteger(entry.sizeBytes) || entry.sizeBytes<1 || entry.sizeBytes>MAX_PUBLIC_ASSET_BYTES ||
        typeof entry.sha256!=="string" || !HASH.test(entry.sha256) || !["image/jpeg","image/png","image/webp"].includes(entry.mime)) throw invalid();
    totalBytes+=entry.sizeBytes;
    if (totalBytes>256*1024*1024) throw invalid();
    const ref=JSON.stringify([entry.bucket,entry.path]);
    if (map.has(entry.id) || refs.has(ref)) throw invalid();
    refs.add(ref); map.set(entry.id,Object.freeze({ ...entry }));
  }
  return Object.freeze({ lookup: id => map.get(id) ?? null });
}

export function createPublicAssetService({ catalog, objectStore, authService, legacyOrigin }) {
  if (!catalog?.lookup || !objectStore?.read || !authService?.authenticate) throw new TypeError("Dependências de ativos ausentes.");
  return Object.freeze({
    async read(id) {
      if (typeof id!=="string" || !PUBLIC_ASSET_ID.test(id)) throw notFound();
      const record=catalog.lookup(id);
      if (!record) throw notFound();
      const bytes=await objectStore.read(id);
      if (!publicAssetImage(bytes,record.mime) || bytes.length!==record.sizeBytes ||
          createHash("sha256").update(bytes).digest("hex")!==record.sha256) throw unavailable();
      return { bytes,mime:record.mime };
    },
    async companyLogo(accessToken) {
      return authService.authenticate(accessToken,async ({ client,account }) => {
        await client.query("set local search_path = pg_catalog");
        await guardContext(client);
        const { rows: [security] } = await client.query(`select current_user='anjolav_api' as api,
          auth.uid()=$1::uuid as actor, private.current_tenant_id()::text as tenant,
          (current_database()='anjolav_dev_proprio' or current_database() ~ '^anjolav_acl_clone_[a-z0-9_]+$') as dev_database,
          coalesce(row_security_active(to_regclass('public.configuracoes_gerais')),false) as rls`,[account.id]);
        if (security?.api!==true || security.actor!==true || security.dev_database!==true || security.rls!==true || !UUID.test(security.tenant ?? "")) throw unavailable();
        const { rows }=await client.query(`select logo_url from public.configuracoes_gerais
          where tenant_id=private.current_tenant_id() limit 2`);
        if (rows.length>1) throw unavailable();
        if (!rows.length || rows[0].logo_url===null || rows[0].logo_url==="") return { assetId:null };
        const ref=parseLegacyPublicAssetUrl(rows[0].logo_url,legacyOrigin);
        if (!ref || ref.bucket!=="company-assets" || ref.tenantId!==security.tenant || !catalog.lookup(ref.id)) throw unavailable();
        return { assetId:ref.id };
      },{ readOnly:true });
    },
  });
}
