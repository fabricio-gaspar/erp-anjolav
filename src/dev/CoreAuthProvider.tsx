import { createCoreCatalogClient, type CatalogArea } from "@/lib/coreCatalogClient";
import { createCoreAdminFinanceSettingsClient } from "@/lib/coreAdminFinanceSettingsClient";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createCoreAuthClient, type AuthContext as CoreContext, type AuthenticationResult } from "@/lib/coreAuthClient";
import { createCoreCustomerClient, type CustomerSearchArea, type CustomerSearchInput, type CustomerSearchResult } from "@/lib/coreCustomerClient";
import { createCoreOrderAttachmentsClient, type CoreAttachment } from "@/lib/coreOrderAttachmentsClient";
import type { OrderAttachmentCategory } from "@/lib/orderAttachmentRules";
import { coreAdminActivationEnabled, coreFilesEnabled, coreStockEnabled, coreManualRecoveryEnabled, coreProductionEnabled, coreCustomerWriteEnabled, coreIndustrialBillingEnabled, coreSupplierDirectoryEnabled, coreCatalogEnabled } from "./coreDevMode";
import { createCoreCustomerWriteClient } from "@/lib/coreCustomerWriteClient";
import { createCorePdvClient } from "@/lib/corePdvClient";
import { createCoreSupplierDirectoryClient, type SupplierPage, type SupplierScope } from "@/lib/coreSupplierDirectoryClient";
import { createCoreStockClient } from "@/lib/coreStockClient";
import { createCoreIndustrialBillingClient } from "@/lib/coreIndustrialBillingClient";
import { createCoreAgendaClient } from "@/lib/coreAgendaClient";
import { createCoreProductionClient } from "@/lib/coreProductionClient";
import { createCoreEmployeeClient } from "@/lib/coreEmployeeClient";
import { createDevPublicAssetClient } from "./corePublicAssets";
import { changeOwnPassword, sessionAccountId, sessionExpiry } from "./corePasswordChange";

type Challenge = { token: string; factorId?: string; needsEnrollment: boolean; secret?: string; uri?: string };
type State = { phase: "signed_out" | "challenge" | "authenticated"; context: CoreContext | null; challenge: Challenge | null; expiresAt?: number; cacheScope?: string; accountId?: string };
type CoreAuth = {
  state: State;
  busy: boolean;
  notice: string | null;
  login: (login: string, password: string) => Promise<void>;
  activate: (token: string, password: string) => Promise<void>;
  consumeAdminActivation: (token: string, password: string) => Promise<void>;
  issueAdminActivation: (targetUserId: string) => Promise<{ activationUrl: string; expiresAt: string }>;
  requestPasswordReset: (login: string) => Promise<void>;
  resetPassword: (token: string, password: string) => Promise<void>;
  changeOwnPassword: (currentPassword: string, password: string) => Promise<void>;
  enroll: () => Promise<void>;
  verify: (code: string) => Promise<void>;
  cancelChallenge: () => void;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  search: (input: CustomerSearchInput, signal?: AbortSignal) => Promise<CustomerSearchResult>;
  directory: (input: CustomerSearchInput, signal?: AbortSignal) => Promise<CustomerSearchResult>;
  listOrderAttachments: (orderId: string, tenantId: string, signal?: AbortSignal) => Promise<CoreAttachment[]>;
  readOrderAttachment: (attachment: CoreAttachment, tenantId: string, signal?: AbortSignal) => Promise<Blob>;
  uploadOrderAttachment: (input: { tenantId: string; orderId: string; requestId: string; category: OrderAttachmentCategory; description: string; file: File }, signal?: AbortSignal) => Promise<unknown>;
  pendingOrderAttachment: (tenantId: string, orderId: string, signal?: AbortSignal) => Promise<string | null>;
  reserveOrderAttachment: (tenantId: string, orderId: string, requestId: string, signal?: AbortSignal) => Promise<void>;
  resolveOrderAttachment: (tenantId: string, orderId: string, requestId: string, signal?: AbortSignal) => Promise<"committed" | "cancelled">;
  supplierSearch: (input: SupplierScope & { term: string; page: number }, signal: AbortSignal) => Promise<SupplierPage>;
  stock: <T>(operation: (client: ReturnType<typeof createCoreStockClient>) => Promise<T>) => Promise<T>;
  pdv: <T>(operation: (client: ReturnType<typeof createCorePdvClient>) => Promise<T>) => Promise<T>;
  industrialBilling: <T>(operation: (client: ReturnType<typeof createCoreIndustrialBillingClient>) => Promise<T>) => Promise<T>;
  agenda: <T>(operation: (client: ReturnType<typeof createCoreAgendaClient>) => Promise<T>) => Promise<T>;
  production: <T>(operation: (client: ReturnType<typeof createCoreProductionClient>) => Promise<T>) => Promise<T>;
  catalog: <T>(area: CatalogArea, operation: (client: ReturnType<typeof createCoreCatalogClient>, scope: { tenantId: string; area: CatalogArea }) => Promise<T>) => Promise<T>;
  customerEditor: <T>(area: CustomerSearchArea, operation: (client: ReturnType<typeof createCoreCustomerWriteClient>, scope: { tenantId: string; area: CustomerSearchArea }) => Promise<T>) => Promise<T>;
  financeSettings: <T>(operation: (client: ReturnType<typeof createCoreAdminFinanceSettingsClient>) => Promise<T>) => Promise<T>;
  employee: <T>(operation: (client: ReturnType<typeof createCoreEmployeeClient>) => Promise<T>) => Promise<T>;
  publicCompanyLogo: (signal?: AbortSignal) => Promise<string | null>;
};

const AuthContext = createContext<CoreAuth | null>(null);
const signedOut: State = { phase: "signed_out", context: null, challenge: null };

export function CoreAuthProvider({ origin, children }: { origin: string; children: ReactNode }) {
  const [clients] = useState(() => {
    const auth = createCoreAuthClient({ baseUrl: origin });
    return { auth, catalog: createCoreCatalogClient(origin, auth), agenda: createCoreAgendaClient(origin, auth), financeSettings: createCoreAdminFinanceSettingsClient(origin, auth), suppliers: coreSupplierDirectoryEnabled() ? createCoreSupplierDirectoryClient(origin, auth) : null, publicAssets: createDevPublicAssetClient(auth), editor: coreCustomerWriteEnabled() ? createCoreCustomerWriteClient(origin, auth) : null, stock: coreStockEnabled() ? createCoreStockClient(origin, auth) : null, pdv: createCorePdvClient(origin, auth), employees: createCoreEmployeeClient(origin, auth), production: createCoreProductionClient(origin, auth), billing: createCoreIndustrialBillingClient(origin, auth), customers: createCoreCustomerClient({ baseUrl: origin, authClient: auth }),
      files: coreFilesEnabled()
        ? createCoreOrderAttachmentsClient({ baseUrl: origin, authClient: auth }) : null };
  });
  const [state, setState] = useState<State>(signedOut);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const busyRef = useRef(false);
  const challengeRef = useRef<Challenge | null>(null);

  function reset() {
    challengeRef.current = null;
    setState(signedOut);
  }
  function accept(result: AuthenticationResult) {
    if (result.state === "authenticated") {
      challengeRef.current = null;
      setState({ phase: "authenticated", context: result.context, challenge: null,
        expiresAt: sessionExpiry(result.accessToken, result.accessTokenExpiresIn), accountId: sessionAccountId(result.accessToken), cacheScope: crypto.randomUUID() });
      return;
    }
    const challenge: Challenge = {
      token: result.challengeToken,
      factorId: result.state === "mfa_required" ? result.factorId : undefined,
      needsEnrollment: result.state === "mfa_enrollment_required",
    };
    challengeRef.current = challenge;
    setState({ phase: "challenge", context: null, challenge });
  }
  async function exclusive<T>(action: () => Promise<T>): Promise<T> {
    if (busyRef.current) throw new Error("Aguarde a operação em andamento.");
    busyRef.current = true;
    setBusy(true);
    try { return await action(); }
    finally { busyRef.current = false; setBusy(false); }
  }
  useEffect(() => {
    if (state.phase !== "authenticated" || !state.expiresAt) return;
    const expiresAt = state.expiresAt;
    const expire = () => {
      challengeRef.current = null;
      setState(signedOut);
      setNotice("A sessão da API expirou. Entre novamente para pesquisar.");
    };
    const expireIfNeeded = () => { if (Date.now() >= expiresAt) expire(); };
    const timeout = window.setTimeout(expire, Math.max(0, expiresAt - Date.now()));
    window.addEventListener("focus", expireIfNeeded);
    document.addEventListener("visibilitychange", expireIfNeeded);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("focus", expireIfNeeded);
      document.removeEventListener("visibilitychange", expireIfNeeded);
    };
  }, [state.phase, state.expiresAt]);

  async function searchCustomers(input: CustomerSearchInput, signal?: AbortSignal, directory = false) {
    if (state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt) throw new Error("Entre novamente para continuar.");
    const requestToken = clients.auth.getAccessToken();
    try {
      return await (directory ? clients.customers.directory(input, signal) : clients.customers.search(input, signal));
    } catch (error) {
      if (!signal?.aborted && requestToken && requestToken === clients.auth.getAccessToken() &&
          typeof error === "object" && error !== null && "status" in error && error.status === 401) reset();
      throw error;
    }
  }
  async function withFiles<T>(signal: AbortSignal | undefined, operation: (files: NonNullable<typeof clients.files>) => Promise<T>): Promise<T> {
    if (state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt || !clients.files) throw new Error("Anexos indisponíveis ou sessão expirada.");
    const token = clients.auth.getAccessToken();
    try { return await operation(clients.files); }
    catch (error) {
      if (!signal?.aborted && token && token === clients.auth.getAccessToken() &&
          typeof error === "object" && error !== null && "status" in error && error.status === 401) reset();
      throw error;
    }
  }
  const value: CoreAuth = {
    state,
    busy,
    notice,
    login: (login, password) => exclusive(async () => {
      setNotice(null);
      reset();
      accept(await clients.auth.login(login, password));
    }),
    activate: (token, password) => exclusive(async () => {
      reset();
      accept(await clients.auth.activate(token, password));
    }),
    consumeAdminActivation: (token, password) => exclusive(async () => {
      if (!coreAdminActivationEnabled() || state.phase !== "signed_out") throw new Error("Ativação indisponível nesta sessão.");
      reset();
      accept(await clients.auth.consumeAdminActivation(token, password));
    }),
    issueAdminActivation: (targetUserId) => exclusive(async () => {
      const context = state.context?.securityContext;
      const tenantId = context?.tenantId;
      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!coreAdminActivationEnabled() || state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt ||
          context?.isAdmin !== true || typeof tenantId !== "string" || !uuid.test(tenantId) || !uuid.test(targetUserId)) {
        throw new Error("Emissão indisponível para esta sessão ou destinatário.");
      }
      const token = clients.auth.getAccessToken();
      try { return await clients.auth.issueAdminActivation(tenantId, targetUserId, window.location.origin); }
      catch (error) {
        if (token && token === clients.auth.getAccessToken() && typeof error === "object" && error !== null && "status" in error && error.status === 401) reset();
        throw error;
      }
    }),
    requestPasswordReset: () => exclusive(async () => {
      throw new Error("Solicitação de recuperação indisponível neste ambiente.");
    }),
    resetPassword: (token, password) => exclusive(async () => {
      if (!coreManualRecoveryEnabled() || state.phase !== "signed_out" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
        throw new Error("Recuperação indisponível nesta sessão.");
      }
      reset();
      accept(await clients.auth.resetPassword(token, password));
    }),
    changeOwnPassword: (currentPassword, password) => exclusive(async () => {
      if (state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt || !state.accountId) {
        throw new Error("Entre novamente para continuar.");
      }
      setNotice(null);
      try {
        const result = await changeOwnPassword(clients.auth, state.accountId, currentPassword, password);
        setState({ phase: "authenticated", ...result, challenge: null, cacheScope: crypto.randomUUID() });
      } catch (error) {
        reset();
        setNotice("Não foi possível confirmar a alteração da senha. Entre novamente e verifique qual senha está válida.");
        throw error;
      }
    }),
    enroll: () => exclusive(async () => {
      const current = challengeRef.current;
      if (!current?.needsEnrollment) throw new Error("Nenhum cadastro de autenticador pendente.");
      const enrollment = await clients.auth.enrollMfa(current.token);
      const challenge = { ...current, factorId: enrollment.factorId, needsEnrollment: false, secret: enrollment.secret, uri: enrollment.uri };
      challengeRef.current = challenge;
      setState({ phase: "challenge", context: null, challenge });
    }),
    cancelChallenge: () => { if (!busyRef.current) reset(); },
    verify: (code) => exclusive(async () => {
      const current = challengeRef.current;
      if (!current?.factorId) throw new Error("Nenhum desafio de autenticação pendente.");
      accept(await clients.auth.verifyMfa(current.token, current.factorId, code));
    }),
    refresh: () => exclusive(async () => {
      setNotice(null);
      reset();
      try {
        const session = await clients.auth.refresh();
        const context = await clients.auth.context();
        setState({ phase: "authenticated", context, challenge: null,
          expiresAt: sessionExpiry(session.accessToken, session.accessTokenExpiresIn), accountId: sessionAccountId(session.accessToken), cacheScope: crypto.randomUUID() });
      } catch (error) {
        reset();
        throw error;
      }
    }),
    logout: () => exclusive(async () => {
      setNotice(null);
      try { await clients.auth.logout(); }
      catch (error) {
        setNotice("Não foi possível confirmar o encerramento no servidor; a sessão local foi removida.");
        throw error;
      } finally { reset(); }
    }),
    search: (input, signal) => searchCustomers(input, signal),
    directory: (input, signal) => searchCustomers(input, signal, true),
    listOrderAttachments: (orderId, tenantId, signal) => withFiles(signal, files => files.list(orderId, tenantId, signal)),
    readOrderAttachment: (attachment, tenantId, signal) => withFiles(signal, files => files.read(attachment, tenantId, signal)),
    uploadOrderAttachment: (input, signal) => withFiles(signal, files => files.upload(input, signal)),
    pendingOrderAttachment: (tenantId, orderId, signal) => withFiles(signal, files => files.pending(tenantId, orderId, signal)),
    reserveOrderAttachment: (tenantId, orderId, requestId, signal) => withFiles(signal, files => files.reserve(tenantId, orderId, requestId, signal)),
    resolveOrderAttachment: (tenantId, orderId, requestId, signal) => withFiles(signal, files => files.resolve(tenantId, orderId, requestId, signal)),
    supplierSearch: async (input, signal) => {
      const tenantId = state.context?.securityContext.tenantId;
      if (!coreSupplierDirectoryEnabled() || !clients.suppliers || state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt || typeof tenantId !== "string" || input.tenantId !== tenantId) throw new Error("Fornecedores indisponíveis ou sessão expirada.");
      const token = clients.auth.getAccessToken();
      try { return await clients.suppliers.search(input, signal); }
      catch (error) {
        if (!signal.aborted && token && token === clients.auth.getAccessToken() && typeof error === "object" && error !== null && "status" in error && error.status === 401) reset();
        throw error;
      }
    },
    stock: async operation => {
      if (!coreStockEnabled() || !clients.stock || state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt) throw new Error("Estoque indisponível ou sessão expirada.");
      const token = clients.auth.getAccessToken();
      try { return await operation(clients.stock); }
      catch (error) {
        if (token && token === clients.auth.getAccessToken() && typeof error === "object" && error !== null && "status" in error && error.status === 401) reset();
        throw error;
      }
    },
    publicCompanyLogo: async signal => {
      if (state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt) throw new Error("Sessão indisponível.");
      return clients.publicAssets.companyLogo(signal);
    },
    catalog: async (area, operation) => {
      const tenantId = state.context?.securityContext.tenantId;
      if (!coreCatalogEnabled() || state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt || typeof tenantId !== "string") throw new Error("Catálogo próprio indisponível.");
      const token = clients.auth.getAccessToken();
      try { return await operation(clients.catalog, { tenantId, area }); }
      catch (error) {
        if (token && token === clients.auth.getAccessToken() && typeof error === "object" && error !== null && "status" in error && error.status === 401) reset();
        throw error;
      }
    },
    customerEditor: async (area, operation) => {
      const tenantId = state.context?.securityContext.tenantId;
      if (!coreCustomerWriteEnabled() || !clients.editor || state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt || typeof tenantId !== "string") throw new Error("Cadastro próprio indisponível.");
      const token = clients.auth.getAccessToken();
      try { return await operation(clients.editor, { tenantId, area }); }
      catch (error) {
        if (token && token === clients.auth.getAccessToken() && typeof error === "object" && error !== null && "status" in error && error.status === 401) reset();
        throw error;
      }
    },
    financeSettings: async operation => {
      if (import.meta.env.VITE_DEV_ADMIN_FINANCE_SETTINGS !== "core" || state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt) throw new Error("Configurações indisponíveis ou sessão expirada.");
      const token = clients.auth.getAccessToken();
      try { return await operation(clients.financeSettings); }
      catch (error) {
        if (token && token === clients.auth.getAccessToken() && typeof error === "object" && error !== null && "status" in error && error.status === 401) reset();
        throw error;
      }
    },
    employee: async operation => {
      if (state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt) throw new Error("Entre novamente para continuar.");
      const token = clients.auth.getAccessToken();
      try { return await operation(clients.employees); }
      catch (error) {
        if (token && token === clients.auth.getAccessToken() && typeof error === "object" && error !== null && "status" in error && error.status === 401) reset();
        throw error;
      }
    },
    industrialBilling: async operation => {
      if (!coreIndustrialBillingEnabled() || state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt) throw new Error("Faturamento indisponível ou sessão expirada.");
      const token = clients.auth.getAccessToken();
      try { return await operation(clients.billing); }
      catch (error) {
        if (token && token === clients.auth.getAccessToken() && typeof error === "object" && error !== null && "status" in error && error.status === 401) reset();
        throw error;
      }
    },
    agenda: async operation => {
      if (state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt) throw new Error("Entre novamente para continuar.");
      const token = clients.auth.getAccessToken();
      try { return await operation(clients.agenda); }
      catch (error) {
        if (token && token === clients.auth.getAccessToken() && typeof error === "object" && error !== null && "status" in error && error.status === 401) reset();
        throw error;
      }
    },
    production: async operation => {
      if (!coreProductionEnabled() || state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt) throw new Error("Produção indisponível ou sessão expirada.");
      const token = clients.auth.getAccessToken();
      try { return await operation(clients.production); }
      catch (error) {
        if (token && token === clients.auth.getAccessToken() && typeof error === "object" && error !== null && "status" in error && error.status === 401) reset();
        throw error;
      }
    },
    pdv: async operation => {
      if (state.phase !== "authenticated" || !state.expiresAt || Date.now() >= state.expiresAt) throw new Error("Entre novamente para continuar.");
      const token = clients.auth.getAccessToken();
      try { return await operation(clients.pdv); }
      catch (error) {
        if (token && token === clients.auth.getAccessToken() && typeof error === "object" && error !== null && "status" in error && error.status === 401) reset();
        throw error;
      }
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useCoreAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("CoreAuthProvider ausente.");
  return value;
}

export function useOptionalCoreAuth() { return useContext(AuthContext); }
