import type { createCoreAuthClient } from "./coreAuthClient";
import type { ClientIdentityDraft, ClientDuplicateCandidate } from "./clientIdentity";
import type { ClientAddressDraft } from "./clientAddress";
import type { Cliente, EnderecoCliente } from "@/hooks/useClientes";
import type { CustomerSearchArea } from "./coreCustomerClient";

type Scope = { tenantId: string; area: CustomerSearchArea };
type Auth = Pick<ReturnType<typeof createCoreAuthClient>, "getAccessToken">;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const obj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const responseError = () => new Error("Resposta inválida do serviço de clientes.");
const nullableString = (v: unknown) => v === null || typeof v === "string";
const coordinate = (v: unknown, maximum: number): number | null => {
  if (v === null) return null;
  if (typeof v !== "number" && (typeof v !== "string" || !/^-?\d+(?:\.\d+)?$/.test(v))) throw responseError();
  const n = Number(v); if (!Number.isFinite(n) || Math.abs(n) > maximum) throw responseError(); return n;
};

export function createCoreCustomerWriteClient(origin: string, auth: Auth) {
  const url = new URL(origin);
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const devHttps = url.origin === "https://dev.anjolav.wfdigital.com.br";
  if ((!local && !devHttps) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("Origem da API de clientes inválida.");
  async function request(path: string, scope: Scope, extra: Record<string, unknown>, signal?: AbortSignal) {
    if (!UUID.test(scope.tenantId) || !["residencial", "industrial"].includes(scope.area)) throw new Error("Escopo inválido.");
    const token = auth.getAccessToken(); if (!token) throw new Error("Sessão indisponível.");
    let response: Response;
    try {
      response = await fetch(`${url.origin}${path}`, { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ ...extra, ...scope }) });
    } catch (error) { if (signal?.aborted) throw error; throw new Error("Conexão indisponível. Confira o cadastro antes de repetir a operação."); }
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(response.status === 409 ? "Conflito no cadastro. Revise os dados antes de tentar novamente." : "Operação de cliente indisponível ou não autorizada.");
      Object.assign(error, { status: response.status }); throw error;
    }
    if (!obj(payload) || !obj(payload.data)) throw responseError();
    return payload.data;
  }
  function customer(value: unknown): Cliente {
    if (!obj(value) || typeof value.id !== "string" || !UUID.test(value.id) || typeof value.razao_social !== "string" ||
      !["cpf","cnpj"].includes(String(value.tipo_pessoa)) || !["domestico","residencial","industrial"].includes(String(value.classificacao)) ||
      typeof value.ativo !== "boolean" || typeof value.created_at !== "string" || typeof value.updated_at !== "string" ||
      !["padrao","personalizada","cesto"].includes(String(value.tabela_preco_tipo)) ||
      ![value.cpf_cnpj,value.nome_fantasia,value.email,value.telefone,value.telefone2,value.contato,value.inscricao_estadual,value.inscricao_municipal,value.regime_tributario,value.observacoes].every(nullableString)) throw responseError();
    return value as unknown as Cliente;
  }
  function address(value: unknown, customerId: string): EnderecoCliente {
    if (!obj(value) || typeof value.id !== "string" || !UUID.test(value.id) || value.cliente_id !== customerId ||
      !["principal","coleta","entrega","faturamento","outro"].includes(String(value.tipo)) || typeof value.principal !== "boolean" || typeof value.ativo !== "boolean" ||
      typeof value.created_at !== "string" || typeof value.updated_at !== "string" ||
      ![value.nome,value.cep,value.logradouro,value.numero,value.complemento,value.bairro,value.cidade,value.uf,value.pais,value.instrucoes].every(nullableString)) throw responseError();
    const latitude = coordinate(value.latitude, 90), longitude = coordinate(value.longitude, 180);
    if ((latitude === null) !== (longitude === null)) throw responseError();
    return { ...value, latitude, longitude } as unknown as EnderecoCliente;
  }
  return {
    get: async (scope: Scope, customerId: string, signal?: AbortSignal) => {
      const data = await request("/v1/customers/edit/get", scope, { customerId }, signal); const value = customer(data.customer);
      if (value.id !== customerId) throw responseError(); return value;
    },
    addresses: async (scope: Scope, customerId: string, signal?: AbortSignal) => {
      const data = await request("/v1/customers/edit/addresses", scope, { customerId }, signal);
      if (!Array.isArray(data.items) || data.items.length > 100) throw responseError();
      return data.items.map(item => address(item, customerId));
    },
    review: async (scope: Scope, identity: ClientIdentityDraft) => {
      const data = await request("/v1/customers/edit/review", scope, { identity });
      if (!Array.isArray(data.items) || data.items.length > 50) throw responseError();
      return data.items.map(item => {
        if (!obj(item) || typeof item.id !== "string" || !UUID.test(item.id) || typeof item.name !== "string" || typeof item.active !== "boolean" ||
            typeof item.documentConflict !== "boolean" || !["domestico","residencial","industrial"].includes(String(item.classification)) ||
            ![item.maskedDocument,item.maskedPhone,item.maskedEmail].every(nullableString) || !Array.isArray(item.matches) || !item.matches.every((reason: unknown) => ["document","phone","email","name","documento","telefone","nome"].includes(String(reason)))) throw responseError();
        return item as unknown as ClientDuplicateCandidate;
      });
    },
    save: async (scope: Scope, identity: ClientIdentityDraft) => customer((await request("/v1/customers/save", scope, { identity })).customer),
    saveAddress: async (scope: Scope, customerId: string, value: ClientAddressDraft) => address((await request("/v1/customers/address/save", scope, { customerId, address: value })).address, customerId),
  };
}
