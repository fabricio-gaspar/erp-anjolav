import { createCoreAuthClient, type AuthenticationResult } from "../src/lib/coreAuthClient";
import { createCoreCustomerClient, type CustomerSearchArea } from "../src/lib/coreCustomerClient";

// This entry is only served by Vite's local development server. It is not an
// entry point of the ERP build, even when that build uses development mode.
const env = (import.meta as ImportMeta & { env: { DEV: boolean; VITE_CORE_API_DEV_ORIGIN?: string } }).env;
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = element<HTMLParagraphElement>("status");
const diagnostic = element<HTMLDivElement>("diagnostic");
const loginForm = element<HTMLFormElement>("login-form");
const login = element<HTMLInputElement>("login");
const password = element<HTMLInputElement>("password");
const mfa = element<HTMLDivElement>("mfa");
const mfaMessage = element<HTMLParagraphElement>("mfa-message");
const enrollButton = element<HTMLButtonElement>("enroll");
const mfaSecret = element<HTMLPreElement>("mfa-secret");
const mfaForm = element<HTMLFormElement>("mfa-form");
const mfaCode = element<HTMLInputElement>("mfa-code");
const refreshButton = element<HTMLButtonElement>("refresh");
const contextButton = element<HTMLButtonElement>("context");
const logoutButton = element<HTMLButtonElement>("logout");
const authOutput = element<HTMLPreElement>("auth-output");
const tenant = element<HTMLInputElement>("tenant");
const area = element<HTMLSelectElement>("area");
const term = element<HTMLInputElement>("term");
const searchForm = element<HTMLFormElement>("search-form");
const searchButton = element<HTMLButtonElement>("search");
const searchOutput = element<HTMLPreElement>("search-output");
const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("button"));
const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);

function showOutput(output: HTMLPreElement, value?: unknown) {
  output.textContent = value === undefined ? "" : JSON.stringify(value, null, 2);
  output.hidden = value === undefined;
}

function start() {
  if (!env.DEV || !loopback.has(window.location.hostname)) {
    throw new Error("Diagnóstico disponível somente no servidor de desenvolvimento local.");
  }
  const configured = env.VITE_CORE_API_DEV_ORIGIN?.trim();
  if (!configured) throw new Error("Configure VITE_CORE_API_DEV_ORIGIN para a API DEV local.");
  const url = new URL(configured);
  if (!loopback.has(url.hostname) || url.hostname !== window.location.hostname) {
    throw new Error("A API deve usar o mesmo endereço local do navegador (localhost ou 127.0.0.1).");
  }
  const auth = createCoreAuthClient({ baseUrl: configured });
  const customers = createCoreCustomerClient({ baseUrl: configured, authClient: auth });
  element<HTMLParagraphElement>("api-origin").textContent = `API local: ${url.origin}`;
  diagnostic.hidden = false;
  status.textContent = "Pronto. Entre com uma conta de DEV.";

  let challenge: { token: string; factorId?: string; needsEnrollment: boolean } | null = null;
  let busy = false;
  function updateControls() {
    for (const button of buttons) button.disabled = busy;
    const signedIn = Boolean(auth.getAccessToken());
    contextButton.disabled = busy || !signedIn;
    logoutButton.disabled = busy || !signedIn;
    searchButton.disabled = busy || !signedIn;
    mfaForm.hidden = !challenge?.factorId;
    mfa.hidden = !challenge;
    enrollButton.hidden = !challenge?.needsEnrollment;
  }
  function clearChallenge() {
    challenge = null;
    mfaCode.value = "";
    mfaSecret.textContent = "";
    mfaSecret.hidden = true;
  }
  function setAuthentication(result: AuthenticationResult) {
    clearChallenge();
    showOutput(authOutput);
    showOutput(searchOutput);
    if (result.state === "authenticated") {
      const company = result.context.securityContext.tenantId;
      tenant.value = typeof company === "string" ? company : "";
      showOutput(authOutput, result.context);
      status.textContent = "Sessão autenticada.";
    } else {
      challenge = { token: result.challengeToken, factorId: result.state === "mfa_required" ? result.factorId : undefined, needsEnrollment: result.state === "mfa_enrollment_required" };
      mfaMessage.textContent = challenge.needsEnrollment ? "Cadastre um autenticador de DEV para continuar." : "Informe o código do autenticador de DEV.";
      status.textContent = "Confirmação em duas etapas necessária.";
    }
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    busy = true;
    updateControls();
    try { await action(); }
    catch (error) { status.textContent = error instanceof Error ? error.message : "Não foi possível concluir a operação."; }
    finally { busy = false; updateControls(); }
  }
  loginForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void run(async () => {
      clearChallenge();
      showOutput(authOutput);
      showOutput(searchOutput);
      try { setAuthentication(await auth.login(login.value, password.value)); }
      finally { password.value = ""; }
    });
  });
  enrollButton.addEventListener("click", () => void run(async () => {
    if (!challenge?.needsEnrollment) return;
    const enrollment = await auth.enrollMfa(challenge.token);
    challenge.factorId = enrollment.factorId;
    challenge.needsEnrollment = false;
    mfaSecret.textContent = `Chave para o autenticador de DEV: ${enrollment.secret}`;
    mfaSecret.hidden = false;
    mfaMessage.textContent = "Adicione a chave ao autenticador e informe o código.";
    status.textContent = "Autenticador preparado.";
  }));
  mfaForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void run(async () => {
      if (!challenge?.factorId) return;
      const { token, factorId } = challenge;
      try { setAuthentication(await auth.verifyMfa(token, factorId, mfaCode.value)); }
      finally { mfaCode.value = ""; }
    });
  });
  refreshButton.addEventListener("click", () => void run(async () => {
    clearChallenge();
    showOutput(authOutput);
    showOutput(searchOutput);
    await auth.refresh();
    const context = await auth.context();
    const company = context.securityContext.tenantId;
    tenant.value = typeof company === "string" ? company : "";
    showOutput(authOutput, context);
    status.textContent = "Sessão renovada.";
  }));
  contextButton.addEventListener("click", () => void run(async () => {
    showOutput(authOutput, await auth.context());
    status.textContent = "Contexto atualizado.";
  }));
  logoutButton.addEventListener("click", () => void run(async () => {
    try { await auth.logout(); status.textContent = "Sessão encerrada."; }
    finally { clearChallenge(); tenant.value = ""; showOutput(authOutput); showOutput(searchOutput); }
  }));
  searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void run(async () => {
      showOutput(searchOutput);
      const result = await customers.search({ tenantId: tenant.value.trim(), area: area.value as CustomerSearchArea, term: term.value.trim() });
      showOutput(searchOutput, result.items);
      status.textContent = `${result.items.length} resultado(s).`;
    });
  });
  updateControls();
}

try { start(); }
catch (error) { status.textContent = error instanceof Error ? error.message : "Configuração inválida."; }
