import { createHash } from "node:crypto";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const NAME = "[A-Za-z0-9][A-Za-z0-9._-]{0,159}";
const PATTERNS = Object.freeze({
  "company-assets": new RegExp(`^(${UUID})/logos/${NAME}$`),
  avatars: new RegExp(`^(${UUID})/funcionarios/${NAME}$`),
});
export const MAX_PUBLIC_ASSET_BYTES = 2 * 1024 * 1024;
export const PUBLIC_ASSET_ID = /^[0-9a-f]{64}$/;
export function publicAssetTenant(bucket, name) {
  if (typeof bucket !== "string" || !Object.hasOwn(PATTERNS,bucket) || typeof name !== "string") return null;
  return PATTERNS[bucket].exec(name)?.[1] ?? null;
}
export function publicAssetId(bucket, name) {
  if (!publicAssetTenant(bucket,name)) throw new Error("Referência pública inválida.");
  return createHash("sha256").update(JSON.stringify(["anjolav-public-asset-v1",bucket,name]),"utf8").digest("hex");
}
export function publicAssetImage(bytes, mime) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > MAX_PUBLIC_ASSET_BYTES) return false;
  if (mime === "image/jpeg") return bytes.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]));
  if (mime === "image/png") return bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (mime === "image/webp") return bytes.subarray(0,4).toString("ascii") === "RIFF" && bytes.subarray(8,12).toString("ascii") === "WEBP";
  return false;
}
export function parseLegacyPublicAssetUrl(value, legacyOrigin) {
  if (typeof value !== "string" || !legacyOrigin) return null;
  try {
    const url = new URL(value);
    if (url.origin !== legacyOrigin || url.username || url.password || url.search || url.hash) return null;
    const match = /^\/storage\/v1\/object\/public\/(company-assets|avatars)\/(.+)$/.exec(url.pathname);
    if (!match) return null;
    const name = decodeURIComponent(match[2]), bucket = match[1];
    const tenantId = publicAssetTenant(bucket,name);
    return tenantId ? { bucket,name,tenantId,id:publicAssetId(bucket,name) } : null;
  } catch { return null; }
}
