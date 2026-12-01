/** HTTP client for the core API. A client instance belongs to one browser session. */
export type AuthContext = {
  profile: Record<string, unknown>;
  securityContext: Record<string, unknown>;
  tenantContext: Record<string, unknown>;
};

export type Session = {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshTokenExpiresAt: string;
};

export type AuthenticationResult =
  | (Session & { state: "authenticated"; context: AuthContext })
  | { state: "mfa_required"; challengeToken: string; factorId: string; mfaRequired: boolean; mfaEnrollmentRequired: boolean }
  | { state: "mfa_enrollment_required"; challengeToken: string; mfaRequired: boolean; mfaEnrollmentRequired: boolean };

export type MfaEnrollment = { factorId: string; secret: string; uri: string; challengeToken?: string };

export class CoreAuthError extends Error {
  readonly code: string;
  readonly status: number | null;
  constructor(code: string, message: string, status: number | null = null) {
    super(message);
    this.name = "CoreAuthError";
    this.code = code;
    this.status = status;
  }
}

type ClientOptions = { baseUrl: string; fetch?: typeof globalThis.fetch };
type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function invalidResponse(): CoreAuthError {
  return new CoreAuthError("invalid_response", "Resposta inválida do serviço de autenticação.");
}

function readSession(data: unknown): Session {
  if (!isObject(data) || typeof data.accessToken !== "string" || !data.accessToken ||
      typeof data.accessTokenExpiresIn !== "number" || !Number.isFinite(data.accessTokenExpiresIn) || data.accessTokenExpiresIn <= 0 ||
      typeof data.refreshTokenExpiresAt !== "string" || !Number.isFinite(Date.parse(data.refreshTokenExpiresAt))) throw invalidResponse();
  return { accessToken: data.accessToken, accessTokenExpiresIn: data.accessTokenExpiresIn, refreshTokenExpiresAt: data.refreshTokenExpiresAt };
}

function readContext(data: unknown): AuthContext {
  if (!isObject(data) || !isObject(data.profile) || !isObject(data.securityContext) || !isObject(data.tenantContext)) throw invalidResponse();
  return { profile: data.profile, securityContext: data.securityContext, tenantContext: data.tenantContext };
}

function readAuthentication(data: unknown): AuthenticationResult {
  if (!isObject(data)) throw invalidResponse();
  if (data.state === "authenticated") return { ...readSession(data), context: readContext(data.context), state: "authenticated" };
  if (data.state === "mfa_required" && typeof data.factorId === "string" && data.factorId &&
      typeof data.challengeToken === "string" && data.challengeToken &&
      typeof data.mfaRequired === "boolean" && typeof data.mfaEnrollmentRequired === "boolean") {
    return { state: data.state, factorId: data.factorId, challengeToken: data.challengeToken, mfaRequired: data.mfaRequired, mfaEnrollmentRequired: data.mfaEnrollmentRequired };
  }
  if (data.state === "mfa_enrollment_required" &&
      typeof data.challengeToken === "string" && data.challengeToken &&
      typeof data.mfaRequired === "boolean" && typeof data.mfaEnrollmentRequired === "boolean") {
    return { state: data.state, challengeToken: data.challengeToken, mfaRequired: data.mfaRequired, mfaEnrollmentRequired: data.mfaEnrollmentRequired };
  }
  throw invalidResponse();
}

export function createCoreAuthClient({ baseUrl, fetch: fetchImpl = globalThis.fetch }: ClientOptions) {
  let url: URL;
  try { url = new URL(baseUrl); } catch { throw new Error("Informe uma origem válida para a API."); }
  const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !localHttp) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("A API deve usar uma origem HTTPS, ou HTTP em localhost, sem caminho ou credenciais.");
  }
  if (typeof fetchImpl !== "function") throw new Error("Fetch indisponível.");
  const origin = url.origin;
  let accessToken: string | null = null;
  let refreshInFlight: Promise<Session> | null = null;
  // Serialize operations within this instance: refresh rotates a single-use cookie.
  let pending: Promise<unknown> = Promise.resolve();
  function enqueue<T>(action: () => Promise<T>): Promise<T> {
    const result = pending.then(action);
    pending = result.then(() => undefined, () => undefined);
    return result;
  }
  function requireToken(): string {
    if (!accessToken) throw new CoreAuthError("authentication_required", "Entre novamente para continuar.", 401);
    return accessToken;
  }
  async function request(path: string, body?: JsonObject, token?: string): Promise<unknown> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    let response: Response;
    try {
      response = await fetchImpl(`${origin}${path}`, {
        method: body === undefined ? "GET" : "POST",
        credentials: "include", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
        headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new CoreAuthError("network_error", "Não foi possível conectar ao serviço de autenticação.");
    }
    let payload: unknown;
    try { payload = await response.json(); } catch { if (response.ok) throw invalidResponse(); }
    if (!response.ok) {
      const error = isObject(payload) && isObject(payload.error) ? payload.error : null;
      const code = error && typeof error.code === "string" && /^[a-z0-9_]{1,80}$/.test(error.code) ? error.code : "http_error";
      const message = error && typeof error.message === "string" && error.message.length <= 500 ? error.message : "Não foi possível concluir a solicitação.";
      throw new CoreAuthError(code, message, response.status);
    }
    if (!isObject(payload) || !("data" in payload)) throw invalidResponse();
    return payload.data;
  }
  async function authenticate(path: string, body: JsonObject): Promise<AuthenticationResult> {
    accessToken = null;
    const result = readAuthentication(await request(path, body));
    if (result.state === "authenticated") accessToken = result.accessToken;
    return result;
  }
  async function endSession(path: string): Promise<void> {
    const token = requireToken();
    try {
      const result = await request(path, {}, token);
      if (!isObject(result) || result.ok !== true) throw invalidResponse();
    } finally { accessToken = null; }
  }
  return {
    getAccessToken: (): string | null => accessToken,
    clearAccessToken: (): void => { accessToken = null; },
    login: (login: string, password: string) => enqueue(() => authenticate("/v1/auth/login", { login, password })),
    activate: (token: string, password: string) => enqueue(() => authenticate("/v1/auth/activate", { token, password })),
    consumeAdminActivation: (token: string, password: string) => enqueue(() => {
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw invalidResponse();
      return authenticate("/v1/auth/admin-activation/consume", { token, password });
    }),
    issueAdminActivation: (tenantId: string, targetUserId: string, pageOrigin: string) => enqueue(async () => {
      const data = await request("/v1/admin/activation-links", { tenantId, targetUserId }, requireToken());
      if (!isObject(data) || typeof data.activationUrl !== "string" || typeof data.expiresAt !== "string") throw invalidResponse();
      let link: URL;
      try { link = new URL(data.activationUrl); } catch { throw invalidResponse(); }
      const params = new URLSearchParams(link.hash.slice(1));
      const expiry = Date.parse(data.expiresAt);
      if (link.origin !== pageOrigin || link.username || link.password || link.pathname !== "/ativacao-admin" || link.search ||
          [...params.keys()].length !== 2 || params.getAll("action").length !== 1 || params.get("action") !== "admin-activate" ||
          params.getAll("token").length !== 1 || !/^[A-Za-z0-9_-]{43}$/.test(params.get("token") || "") ||
          !Number.isFinite(expiry) || expiry <= Date.now() || expiry > Date.now() + 31 * 60 * 1000) throw invalidResponse();
      return { activationUrl: link.href, expiresAt: data.expiresAt };
    }),
    requestPasswordReset: (login: string) => enqueue(async () => {
      const data = await request("/v1/auth/password/reset/request", { login });
      if (!isObject(data) || data.accepted !== true) throw invalidResponse();
      return { accepted: true as const };
    }),
    resetPassword: (token: string, password: string) => enqueue(() => authenticate("/v1/auth/password/reset", { token, password })),
    changePassword: (currentPassword: string, password: string) => enqueue(async () => {
      const token = requireToken();
      try {
        const session = readSession(await request("/v1/auth/password/change", { currentPassword, password }, token));
        accessToken = session.accessToken;
        return session;
      } catch (error) {
        // The server may have revoked the old session even if its response was lost.
        accessToken = null;
        throw error;
      }
    }),
    enrollMfa: (challengeToken?: string) => enqueue(async (): Promise<MfaEnrollment> => {
      const data = await request("/v1/auth/mfa/enroll", challengeToken ? { challengeToken } : {}, challengeToken ? undefined : requireToken());
      if (!isObject(data) || typeof data.factorId !== "string" || !data.factorId || typeof data.secret !== "string" || !data.secret ||
          typeof data.uri !== "string" || !data.uri || (data.challengeToken !== undefined && typeof data.challengeToken !== "string")) throw invalidResponse();
      return { factorId: data.factorId, secret: data.secret, uri: data.uri, ...(typeof data.challengeToken === "string" ? { challengeToken: data.challengeToken } : {}) };
    }),
    verifyMfa: (challengeToken: string, factorId: string, code: string) => enqueue(() => authenticate("/v1/auth/mfa/verify", { challengeToken, factorId, code })),
    refresh: () => {
      if (refreshInFlight) return refreshInFlight;
      const operation = enqueue(async () => {
        try {
          const session = readSession(await request("/v1/auth/refresh", {}));
          accessToken = session.accessToken;
          return session;
        } catch (error) {
          // A lost response can leave the cookie/session state ambiguous; do not reuse the token.
          accessToken = null;
          throw error;
        }
      });
      refreshInFlight = operation;
      void operation.then(
        () => { if (refreshInFlight === operation) refreshInFlight = null; },
        () => { if (refreshInFlight === operation) refreshInFlight = null; },
      );
      return operation;
    },
    context: () => enqueue(async () => readContext(await request("/v1/auth/context", undefined, requireToken()))),
    logout: () => enqueue(() => endSession("/v1/auth/logout")),
    logoutAll: () => enqueue(() => endSession("/v1/auth/logout-all")),
  };
}
