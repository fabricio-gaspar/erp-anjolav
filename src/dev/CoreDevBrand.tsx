import { useEffect, useState } from "react";
import { devPublicAssetsEnabled, legacyPublicAssetUrl } from "./corePublicAssets";
import { useCoreAuth } from "./CoreAuthProvider";

type ScopedImage = { scope: string; url: string };
async function loadImage(url: string, signal: AbortSignal): Promise<string> {
  const expected=new URL(url);
  if (expected.origin!==window.location.origin || !/^\/v1\/public-assets\/[0-9a-f]{64}$/.test(expected.pathname) || expected.search || expected.hash) throw new Error("Imagem inválida.");
  const response=await fetch(url,{ signal,credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer" });
  const size=Number(response.headers.get("content-length"));
  const mime=response.headers.get("content-type")?.split(";",1)[0];
  if (!response.ok || response.redirected || response.url!==url || !Number.isSafeInteger(size) || size<1 || size>2*1024*1024 ||
      !mime || !["image/jpeg","image/png","image/webp"].includes(mime)) throw new Error("Imagem inválida.");
  const data=await response.arrayBuffer();
  if (data.byteLength!==size) throw new Error("Imagem inválida.");
  return URL.createObjectURL(new Blob([data],{type:mime}));
}

// Legacy URLs are translated locally and never requested, even on failure.
export function CoreDevBrand() {
  const auth=useCoreAuth();
  const tenant=auth.state.context?.securityContext.tenantId;
  const avatar=auth.state.context?.profile.avatar_url;
  const scope=typeof tenant==="string" && auth.state.cacheScope ? `${auth.state.cacheScope}:${tenant}` : undefined;
  const [logo,setLogo]=useState<ScopedImage | null>(null);
  const [avatarUrl,setAvatarUrl]=useState<ScopedImage | null>(null);
  useEffect(() => {
    const controller=new AbortController(); const urls=new Set<string>();
    setLogo(null); setAvatarUrl(null);
    if (!devPublicAssetsEnabled() || auth.state.phase!=="authenticated" || !scope) return () => controller.abort();
    const load=async (url: string | null, target: (value: ScopedImage | null) => void) => {
      if (!url || controller.signal.aborted) return;
      const objectUrl=await loadImage(url,controller.signal);
      if (controller.signal.aborted) { URL.revokeObjectURL(objectUrl); return; }
      urls.add(objectUrl); target({scope,url:objectUrl});
    };
    void auth.publicCompanyLogo(controller.signal).then(url => load(url,setLogo)).catch(() => {});
    void legacyPublicAssetUrl(avatar,tenant).then(url => load(url,setAvatarUrl)).catch(() => {});
    return () => { controller.abort(); for (const url of urls) URL.revokeObjectURL(url); };
  },[auth.state.phase,scope,tenant,avatar]);
  const logoSrc=auth.state.phase==="authenticated" && logo?.scope===scope ? logo.url : null;
  const avatarSrc=auth.state.phase==="authenticated" && avatarUrl?.scope===scope ? avatarUrl.url : null;
  if (!devPublicAssetsEnabled() || (!logoSrc && !avatarSrc)) return null;
  return <div className="flex items-center gap-3">
    {logoSrc && <img src={logoSrc} alt="Logomarca da empresa" className="max-h-10 max-w-36 object-contain" referrerPolicy="no-referrer" onError={() => setLogo(null)} />}
    {avatarSrc && <img src={avatarSrc} alt="Foto do operador" className="h-9 w-9 rounded-full object-cover" referrerPolicy="no-referrer" onError={() => setAvatarUrl(null)} />}
  </div>;
}
