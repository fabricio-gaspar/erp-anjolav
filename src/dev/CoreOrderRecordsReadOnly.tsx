import { coreDevEnabled, coreFilesEnabled } from "./coreDevMode";
import { useOptionalCoreAuth } from "./CoreAuthProvider";
import { CorePdvAttachmentPanel } from "./CorePdvAttachmentPanel";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Safe adapter for an existing ERP order panel. It never fabricates a legacy
// session and never falls back to Storage if the opt-in or session is absent.
export function CoreOrderRecordsReadOnly({ orderId }: { orderId: string }) {
  const auth = useOptionalCoreAuth();
  const tenant = auth?.state.context?.securityContext.tenantId;
  const scope = auth?.state.cacheScope;
  const normalizedTenant = typeof tenant === "string" ? tenant.toLowerCase() : "";
  const normalizedOrder = orderId.toLowerCase();
  if (!coreDevEnabled() || !coreFilesEnabled() || !auth || auth.state.phase !== "authenticated" ||
      !auth.state.expiresAt || Date.now() >= auth.state.expiresAt || !scope ||
      !UUID.test(normalizedTenant) || !UUID.test(normalizedOrder)) {
    return <section role="alert">Anexos indisponíveis para esta sessão ou empresa.</section>;
  }
  return <CorePdvAttachmentPanel key={`${scope}:${normalizedTenant}:${normalizedOrder}`} tenantId={normalizedTenant} orderId={normalizedOrder} readOnly />;
}
