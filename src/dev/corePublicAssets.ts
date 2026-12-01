// DEV-only translation. Legacy URLs are parsed locally and are never fetched.
const ID = /^[0-9a-f]{64}$/;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const NAME = "[A-Za-z0-9][A-Za-z0-9._-]{0,159}";
const PATHS: Record<string, RegExp> = {
  "company-assets": new RegExp(`^(${UUID})/logos/${NAME}$`),
  avatars: new RegExp(`^(${UUID})/funcionarios/${NAME}$`),
};
function validLegacyOrigin(value: string): boolean {
  try {
    const url=new URL(value);
    return url.protocol === "https:" && /^[a-z0-9-]+\.supabase\.co$/.test(url.hostname) && url.origin === value &&
      !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
  } catch { return false; }
}
export function devPublicAssetsEnabled(): boolean {
  if (import.meta.env.MODE !== "development" || import.meta.env.VITE_APP_ENV !== "development" ||
      import.meta.env.VITE_DEV_AUTH_PROVIDER !== "core" || import.meta.env.VITE_DEV_PUBLIC_ASSETS !== "core") return false;
  const origin=import.meta.env.VITE_CORE_API_DEV_ORIGIN;
  const local=window.location.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(window.location.hostname);
  return typeof origin === "string" && window.location.origin === origin &&
    (local || origin === "https://dev.anjolav.wfdigital.com.br") && validLegacyOrigin(import.meta.env.VITE_DEV_PUBLIC_ASSET_LEGACY_ORIGIN || "");
}
export function publicAssetUrl(id: string): string {
  if (!devPublicAssetsEnabled() || !ID.test(id)) throw new Error("Ativo público indisponível.");
  return `${window.location.origin}/v1/public-assets/${id}`;
}
export async function legacyPublicAssetUrl(value: unknown, tenantId: unknown): Promise<string | null> {
  if (!devPublicAssetsEnabled() || typeof value !== "string" || typeof tenantId !== "string") return null;
  try {
    const url=new URL(value), expected=import.meta.env.VITE_DEV_PUBLIC_ASSET_LEGACY_ORIGIN;
    if (url.origin !== expected || url.username || url.password || url.search || url.hash) return null;
    const match=/^\/storage\/v1\/object\/public\/(company-assets|avatars)\/(.+)$/.exec(url.pathname);
    if (!match) return null;
    const bucket=match[1], name=decodeURIComponent(match[2]);
    const scoped=PATHS[bucket]?.exec(name);
    if (!scoped || scoped[1]!==tenantId) return null;
    const data=new TextEncoder().encode(JSON.stringify(["anjolav-public-asset-v1",bucket,name]));
    const digest=await crypto.subtle.digest("SHA-256",data);
    const id=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
    return publicAssetUrl(id);
  } catch { return null; }
}
export function createDevPublicAssetClient(auth: { getAccessToken: () => string | null }) {
  return Object.freeze({
    async companyLogo(signal?: AbortSignal): Promise<string | null> {
      if (!devPublicAssetsEnabled()) throw new Error("Ativos públicos indisponíveis.");
      const token=auth.getAccessToken(); if (!token) throw new Error("Sessão indisponível.");
      const response=await fetch(`${window.location.origin}/v1/public-assets/company-logo`,{
        method:"POST",credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",signal,
        headers:{"content-type":"application/json",authorization:`Bearer ${token}`},body:"{}",
      });
      if (!response.ok) throw new Error("Logomarca indisponível.");
      const result: unknown=await response.json();
      if (!result || typeof result!=="object" || !("data" in result)) throw new Error("Resposta de logomarca inválida.");
      const data=result.data;
      if (!data || typeof data!=="object" || !("assetId" in data) ||
          !(data.assetId===null || (typeof data.assetId==="string" && ID.test(data.assetId)))) throw new Error("Resposta de logomarca inválida.");
      return data.assetId===null ? null : publicAssetUrl(data.assetId as string);
    },
  });
}
