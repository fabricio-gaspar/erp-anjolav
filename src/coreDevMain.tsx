import { StrictMode } from "react";
import { captureAdminActivationFragment } from "./dev/adminActivationFragment";
import { createRoot } from "react-dom/client";
import { coreDevEnabled, coreDevOrigin, localFilesOriginAllowed } from "./dev/coreDevMode";
import "./index.css";
import "./styles/pdv-dialogs.css";
import "./styles/consulta-rol.css";
import "./styles/responsive-system.css";
import "./styles/admin-panel.css";

const activationCapture = captureAdminActivationFragment();

const element = document.getElementById("root");
if (!element) throw new Error("Root element not found");
const root = createRoot(element);

async function start() {
  try {
    if (activationCapture?.blocked) throw new Error("Ativação indisponível neste ambiente.");
    if (!coreDevEnabled()) throw new Error("Autenticação própria indisponível neste ambiente.");
    coreDevOrigin();
    if (import.meta.env.VITE_DEV_ORDER_ATTACHMENTS === "core" && !localFilesOriginAllowed()) {
      throw new Error("Anexos próprios exigem HTTP local direto.");
    }
    const { default: CoreDevApp } = await import("./dev/CoreDevApp");
    root.render(<StrictMode><CoreDevApp activationSecret={activationCapture?.secret ?? null} /></StrictMode>);
  } catch (error) {
    root.render(<main role="alert">{error instanceof Error ? error.message : "Não foi possível iniciar o acesso DEV."}</main>);
  }
}

void start();
