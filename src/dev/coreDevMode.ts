// The deployed DEV build must explicitly name its HTTPS origin. Production-mode
// builds never enable this path even if a feature flag is accidentally present.
const PRODUCTION_HOST = "anjolav-erp.fabriciogasparr.chatgpt.site";
export const coreDevRequested = () => import.meta.env.MODE === "development" && import.meta.env.VITE_DEV_AUTH_PROVIDER === "core";
export const coreDevEnabled = () => coreDevRequested() && import.meta.env.VITE_APP_ENV === "development";
export function localFilesOriginAllowed(): boolean {
  try {
    const api = new URL(import.meta.env.VITE_CORE_API_DEV_ORIGIN || "");
    return window.location.protocol === "http:" && api.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname) && api.hostname === window.location.hostname &&
      !api.username && !api.password && api.pathname === "/" && !api.search && !api.hash;
  } catch { return false; }
}
export function devHttpsFilesOriginAllowed(): boolean {
  const origin = "https://dev.anjolav.wfdigital.com.br";
  return coreDevEnabled() && import.meta.env.VITE_DEV_ATTACHMENTS_HTTPS_PROXY === "caddy-uds" &&
    window.location.origin === origin && import.meta.env.VITE_DEV_FRONTEND_ORIGIN === origin &&
    import.meta.env.VITE_CORE_API_DEV_ORIGIN === origin;
}
export const coreFilesEnabled = () => coreDevEnabled() && import.meta.env.VITE_DEV_ORDER_ATTACHMENTS === "core" &&
  (localFilesOriginAllowed() || devHttpsFilesOriginAllowed());

export function coreDevOrigin(): string {
  if (!coreDevEnabled()) throw new Error("Autenticação própria indisponível neste ambiente.");
  const configured = import.meta.env.VITE_CORE_API_DEV_ORIGIN?.trim();
  if (!configured) throw new Error("Configure a origem da API DEV para iniciar o acesso próprio.");
  const url = new URL(configured);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("Informe apenas a origem da API, sem caminho ou credenciais.");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
  if (local) {
    if (url.hostname !== window.location.hostname || !["http:", "https:"].includes(url.protocol)) throw new Error("A API deve usar o mesmo endereço local do navegador.");
  } else {
    const frontend = import.meta.env.VITE_DEV_FRONTEND_ORIGIN?.trim();
    if (!frontend || window.location.protocol !== "https:" || window.location.hostname === PRODUCTION_HOST ||
        frontend !== window.location.origin || url.origin !== window.location.origin) {
      throw new Error("A origem DEV HTTPS autorizada e a API devem coincidir; produção permanece bloqueada.");
    }
  }
  return url.origin;
}

// This flow is available only in an explicitly opted-in, direct local Vite server.
export const coreAdminActivationEnabled = () => import.meta.env.DEV && coreDevEnabled() &&
  import.meta.env.VITE_DEV_ADMIN_ACTIVATION === "core" && localFilesOriginAllowed();

export const corePdvEnabled = () => coreDevEnabled() && import.meta.env.VITE_DEV_PDV === "core";
export const corePdvPositionsEnabled = () => corePdvEnabled() && import.meta.env.VITE_DEV_PDV_POSITIONS === "core";
export const corePdvCapacityReadEnabled = () => corePdvEnabled() && import.meta.env.VITE_DEV_PDV_CAPACITY_READ === "core";
export const corePdvFinancialReadsEnabled = () => corePdvEnabled() && import.meta.env.VITE_DEV_PDV_FINANCIAL_READS === "core";
export const coreCustomerDirectoryEnabled = () => coreDevEnabled() && import.meta.env.VITE_DEV_CUSTOMERS === "core";
export const coreSupplierDirectoryEnabled = () => coreDevEnabled() && import.meta.env.VITE_DEV_SUPPLIERS === "core";
export const coreStockEnabled = () => coreDevEnabled() && import.meta.env.VITE_DEV_STOCK === "core";
export const coreDbAttachmentsEnabled = () => coreFilesEnabled() && import.meta.env.VITE_DEV_DB_ATTACHMENTS === "core";
export const coreProductionEnabled = () => coreDevEnabled() && import.meta.env.VITE_DEV_PRODUCTION === "core";

export const coreManualRecoveryEnabled = () => import.meta.env.DEV && coreDevEnabled() &&
  import.meta.env.VITE_DEV_MANUAL_PASSWORD_RESET === "core" && localFilesOriginAllowed();

export const coreLegacyAuthEnabled = () => import.meta.env.DEV && coreDevEnabled() &&
  import.meta.env.VITE_DEV_LEGACY_AUTH === "core" && localFilesOriginAllowed();
export function coreCustomerWriteEnabled(): boolean {
  if (!coreDevEnabled() || import.meta.env.VITE_DEV_CUSTOMER_WRITE !== "core") return false;
  if (coreLegacyAuthEnabled()) return true;
  const origin = "https://dev.anjolav.wfdigital.com.br";
  return import.meta.env.VITE_DEV_CUSTOMERS === "core" && window.location.origin === origin &&
    import.meta.env.VITE_DEV_FRONTEND_ORIGIN === origin && import.meta.env.VITE_CORE_API_DEV_ORIGIN === origin;
}

export const coreIndustrialBillingEnabled = () => coreDevEnabled() && import.meta.env.VITE_DEV_INDUSTRIAL_BILLING === "core";
export const coreCatalogEnabled = () => coreLegacyAuthEnabled() && import.meta.env.VITE_DEV_CATALOG === "core";

export const coreAgendaEnabled = () => coreDevEnabled() && import.meta.env.VITE_DEV_AGENDA === "core";

export const coreAgendaWriteEnabled = () => coreAgendaEnabled() && import.meta.env.VITE_DEV_AGENDA_WRITE === "core";
