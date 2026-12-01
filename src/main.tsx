import { StrictMode } from "react";
import { captureAdminActivationFragment } from "./dev/adminActivationFragment";
import { rejectRecoveryUrlSecret } from "./dev/recoveryUrlGuard";
import { createRoot } from "react-dom/client";
import { coreDevRequested, coreDevEnabled, coreDevOrigin, localFilesOriginAllowed } from "./dev/coreDevMode";
import "./index.css";
import "./styles/pdv-dialogs.css";
import "./styles/consulta-rol.css";
import "./styles/responsive-system.css";
import "./styles/admin-panel.css";

const unsafeRecoveryUrl = coreDevRequested() && rejectRecoveryUrlSecret();
const activationCapture = captureAdminActivationFragment();

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Root element not found");

async function startApplication() {
  if (unsafeRecoveryUrl) {
    createRoot(rootElement).render(<main role="alert">Link de recuperação inseguro recusado. Solicite orientação ao administrador.</main>);
    return;
  }
  if (activationCapture?.blocked) {
    createRoot(rootElement).render(<main role="alert">Ativação indisponível neste ambiente.</main>);
    return;
  }
  // DEV requires explicit opt-in and an authorized frontend/API origin.
  // Do not load Supabase or operational routes in this mode: they still depend
  // on a different identity and must not inherit the core API session.
  const coreMode = coreDevRequested();
  const pdvCoreMode = import.meta.env.DEV && import.meta.env.VITE_DEV_PDV_CUSTOMER_PROVIDER === "core";
  const fileCoreMode = import.meta.env.MODE === "development" && import.meta.env.VITE_DEV_ORDER_ATTACHMENTS === "core";
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
  if (fileCoreMode && (!coreMode || !localFilesOriginAllowed())) {
    createRoot(rootElement).render(<main role="alert">Anexos próprios exigem autenticação própria e HTTP local direto.</main>);
    return;
  }
  if (pdvCoreMode && (!local || import.meta.env.VITE_APP_ENV !== "development")) {
    createRoot(rootElement).render(<main role="alert">A busca híbrida está disponível somente em DEV local.</main>);
    return;
  }
  if (coreMode) {
    try { if (!coreDevEnabled()) throw new Error("Configure o ambiente de desenvolvimento."); coreDevOrigin(); }
    catch (error) {
      createRoot(rootElement).render(<main role="alert">{error instanceof Error ? error.message : "Configuração DEV inválida."}</main>);
      return;
    }
  }
  if (coreMode && pdvCoreMode) {
    createRoot(rootElement).render(<main role="alert">Selecione apenas um modo de integração DEV.</main>);
    return;
  }
  const diagnostic = import.meta.env.DEV && local && window.location.pathname === "/dev/autenticacao-propria";
  if (coreMode) {
    const { default: CoreDevApp } = await import("./dev/CoreDevApp");
    createRoot(rootElement).render(<StrictMode><CoreDevApp activationSecret={activationCapture?.secret ?? null} /></StrictMode>);
    return;
  }
  if (diagnostic) {
    const { default: CoreAuthPage } = await import("./dev/CoreAuthPage");
    createRoot(rootElement).render(<StrictMode><CoreAuthPage /></StrictMode>);
    return;
  }
  // Loading these only in the default path also avoids initializing the
  // Supabase SDK or its offline cache in core mode.
  const [{ default: App }, { bootstrapOfflineQueryCache }, { queryClient }] = await Promise.all([
    import("./App.tsx"),
    import("@/lib/offlineQueryCache"),
    import("@/lib/queryClient"),
  ]);
  await bootstrapOfflineQueryCache(queryClient);
  if (pdvCoreMode) {
    const { default: CorePdvBootstrap } = await import("./dev/CorePdvBootstrap");
    createRoot(rootElement).render(<StrictMode><CorePdvBootstrap><App /></CorePdvBootstrap></StrictMode>);
    return;
  }
  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void startApplication();
