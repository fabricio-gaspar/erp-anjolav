import { StrictMode } from "react";
import { captureAdminActivationFragment } from "./dev/adminActivationFragment";
import { rejectRecoveryUrlSecret } from "./dev/recoveryUrlGuard";
import { createRoot } from "react-dom/client";
import { coreDevEnabled, coreDevOrigin, coreFilesEnabled, coreLegacyAuthEnabled } from "./dev/coreDevMode";
import "./index.css";
import "./styles/pdv-dialogs.css";
import "./styles/consulta-rol.css";
import "./styles/responsive-system.css";
import "./styles/admin-panel.css";

const unsafeRecoveryUrl = rejectRecoveryUrlSecret();
const activationCapture = captureAdminActivationFragment();

const element = document.getElementById("root");
if (!element) throw new Error("Root element not found");
const root = createRoot(element);

async function start() {
  try {
    if (unsafeRecoveryUrl) throw new Error("Link de recuperação inseguro recusado. Solicite orientação ao administrador.");
    if (activationCapture?.blocked) throw new Error("Ativação indisponível neste ambiente.");
    if (!coreDevEnabled()) throw new Error("Autenticação própria indisponível neste ambiente.");
    coreDevOrigin();
    if (import.meta.env.VITE_DEV_ORDER_ATTACHMENTS === "core" && !coreFilesEnabled()) {
      throw new Error("Origem de anexos DEV não autorizada.");
    }
    if (import.meta.env.VITE_DEV_LEGACY_AUTH === "core" && !coreLegacyAuthEnabled()) throw new Error("Ponte do ERP exige DEV local direto.");
    if (import.meta.env.DEV && coreLegacyAuthEnabled()) {
      const [{ default: App }, { CoreAuthProvider }, { LegacyActivationProvider }] = await Promise.all([
        import("./App"), import("./dev/CoreAuthProvider"), import("./dev/LegacyActivationContext"),
      ]);
      root.render(<StrictMode><CoreAuthProvider origin={coreDevOrigin()}><LegacyActivationProvider secret={activationCapture?.secret ?? null}><App /></LegacyActivationProvider></CoreAuthProvider></StrictMode>);
      return;
    }
    const { default: CoreDevApp } = await import("./dev/CoreDevApp");
    root.render(<StrictMode><CoreDevApp activationSecret={activationCapture?.secret ?? null} /></StrictMode>);
  } catch (error) {
    root.render(<main role="alert">{error instanceof Error ? error.message : "Não foi possível iniciar o acesso DEV."}</main>);
  }
}

void start();
