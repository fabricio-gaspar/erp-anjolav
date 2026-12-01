import type { createCoreAuthClient } from "./coreAuthClient";

export type CustomerSearchArea = "residencial" | "industrial";
export type CustomerSearchInput = { tenantId: string; area: CustomerSearchArea; term: string };
export type CustomerSearchItem = {
  id: string;
  razao_social: string;
  nome_fantasia: string | null;
  cpf_cnpj: string | null;
  telefone: string | null;
  email: string | null;
};
export type CustomerSearchResult = { items: CustomerSearchItem[] };

export class CoreCustomerError extends Error {
  readonly code: string;
  readonly status: number | null;

  constructor(code: string, message: string, status: number | null = null) {
    super(message);
    this.name = "CoreCustomerError";
    this.code = code;
    this.status = status;
  }
}

type AuthClient = Pick<ReturnType<typeof createCoreAuthClient>, "getAccessToken">;
type ClientOptions = { baseUrl: string; authClient: AuthClient; fetch?: typeof globalThis.fetch };
type JsonObject = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === "object" && !Array.isArray(value);
const isNullableString = (value: unknown): value is string | null => value === null || typeof value === "string";
const invalidResponse = () => new CoreCustomerError("invalid_response", "Resposta inválida do serviço de clientes.");

/** Explicitly instantiate this client to opt in to the core API. */
export function createCoreCustomerClient({ baseUrl, authClient, fetch: fetchImpl = globalThis.fetch }: ClientOptions) {
  let url: URL;
  try { url = new URL(baseUrl); } catch { throw new Error("Informe uma origem válida para a API."); }
  const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !localHttp) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("A API deve usar uma origem HTTPS, ou HTTP em localhost, sem caminho ou credenciais.");
  }
  if (typeof fetchImpl !== "function") throw new Error("Fetch indisponível.");
  if (typeof authClient?.getAccessToken !== "function") throw new Error("Cliente de autenticação inválido.");
  const origin = url.origin;

  async function search(input: CustomerSearchInput, signal?: AbortSignal, directory = false): Promise<CustomerSearchResult> {
    if (!isObject(input) || typeof input.tenantId !== "string" || !UUID.test(input.tenantId) ||
        (input.area !== "residencial" && input.area !== "industrial") || typeof input.term !== "string" ||
        input.term.length > 2048 || input.term.includes("\0") ||
        Object.prototype.hasOwnProperty.call(input, "limit") || Object.prototype.hasOwnProperty.call(input, "cursor")) {
      throw new CoreCustomerError("invalid_request", "Parâmetros de pesquisa inválidos.", 400);
    }
    const accessToken = authClient.getAccessToken();
    if (!accessToken) throw new CoreCustomerError("authentication_required", "Entre novamente para continuar.", 401);

    let response: Response;
    try {
      response = await fetchImpl(`${origin}${directory ? "/v1/customers/directory/search" : "/v1/customers/search"}`, {
        method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ tenantId: input.tenantId, area: input.area, term: input.term }),
        signal,
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new CoreCustomerError("network_error", "Não foi possível conectar ao serviço de clientes.");
    }
    let payload: unknown;
    try { payload = await response.json(); } catch { if (response.ok) throw invalidResponse(); }
    if (!response.ok) {
      const error = isObject(payload) && isObject(payload.error) ? payload.error : null;
      const code = error && typeof error.code === "string" && /^[a-z0-9_]{1,80}$/.test(error.code) ? error.code : "http_error";
      const message = error && typeof error.message === "string" && error.message.length <= 500 ? error.message : "Não foi possível concluir a pesquisa.";
      throw new CoreCustomerError(code, message, response.status);
    }
    if (!isObject(payload) || !isObject(payload.data) || !Array.isArray(payload.data.items) || payload.data.items.length > 20) throw invalidResponse();
    const items = payload.data.items.map((item: unknown): CustomerSearchItem => {
      if (!isObject(item) || typeof item.id !== "string" || !UUID.test(item.id) || typeof item.razao_social !== "string" ||
          !isNullableString(item.nome_fantasia) || !isNullableString(item.cpf_cnpj) ||
          !isNullableString(item.telefone) || !isNullableString(item.email)) throw invalidResponse();
      return { id: item.id, razao_social: item.razao_social, nome_fantasia: item.nome_fantasia,
        cpf_cnpj: item.cpf_cnpj, telefone: item.telefone, email: item.email };
    });
    return { items };
  }
  return {
    search,
    directory: (input: CustomerSearchInput, signal?: AbortSignal) => search(input, signal, true),
  };
}
