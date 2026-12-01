import type { createCoreAuthClient } from "./coreAuthClient";
import { isOrderAttachmentPath, ORDER_ATTACHMENT_CATEGORIES, sanitizeOrderAttachmentFileName, validateOrderAttachmentFile, type OrderAttachmentCategory } from "./orderAttachmentRules";
import type { OrderAttachmentListItem } from "@/components/ordens/OrderAttachmentList";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_BYTES = 8 * 1024 * 1024;
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

export type CoreAttachment = OrderAttachmentListItem & { source: "legacy" | "postgres" };
export class CoreAttachmentError extends Error {
  constructor(message: string, readonly status: number | null = null) { super(message); this.name = "CoreAttachmentError"; }
}

export function createCoreOrderAttachmentsClient({ baseUrl, authClient, fetch: fetchImpl = globalThis.fetch }: {
  baseUrl: string; authClient: Pick<ReturnType<typeof createCoreAuthClient>, "getAccessToken">; fetch?: typeof globalThis.fetch;
}) {
  const origin = new URL(baseUrl);
  const loopback = ["localhost", "127.0.0.1", "[::1]"];
  const local = origin.protocol === "http:" && loopback.includes(origin.hostname) &&
    window.location.protocol === "http:" && window.location.hostname === origin.hostname;
  const devHttps = import.meta.env.MODE === "development" && import.meta.env.VITE_APP_ENV === "development" &&
    import.meta.env.VITE_DEV_AUTH_PROVIDER === "core" && import.meta.env.VITE_DEV_ORDER_ATTACHMENTS === "core" &&
    import.meta.env.VITE_DEV_ATTACHMENTS_HTTPS_PROXY === "caddy-uds" &&
    origin.origin === "https://dev.anjolav.wfdigital.com.br" && window.location.origin === origin.origin &&
    import.meta.env.VITE_DEV_FRONTEND_ORIGIN === origin.origin && import.meta.env.VITE_CORE_API_DEV_ORIGIN === origin.origin;
  if ((!local && !devHttps) || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("Origem de anexos DEV não autorizada.");
  }
  async function request(endpoint: string, data: object, signal?: AbortSignal) {
    const token = authClient.getAccessToken();
    if (!token) throw new CoreAttachmentError("Entre novamente para continuar.", 401);
    let response: Response;
    try {
      response = await fetchImpl(`${origin.origin}${endpoint}`, { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", signal,
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(data) });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new CoreAttachmentError("Não foi possível conectar ao serviço de anexos.");
    }
    if (!response.ok) throw new CoreAttachmentError("Não foi possível acessar os anexos.", response.status);
    return response;
  }
  return {
    async list(orderId: string, tenantId: string, signal?: AbortSignal): Promise<CoreAttachment[]> {
      if (!UUID.test(orderId) || !UUID.test(tenantId)) throw new CoreAttachmentError("Referência de pedido inválida.", 400);
      const response = await request("/v1/order-attachments/list", { orderId }, signal);
      const payload: unknown = await response.json().catch(() => null);
      if (!object(payload) || !object(payload.data) || !Array.isArray(payload.data.items) || payload.data.items.length > 100) throw new CoreAttachmentError("Resposta de anexos inválida.");
      const validateItems = (items: unknown[], source: CoreAttachment["source"]): CoreAttachment[] => items.map((entry: unknown): CoreAttachment => {
        if (!object(entry) || typeof entry.id !== "string" || !UUID.test(entry.id) || entry.ordem_servico_id !== orderId ||
            typeof entry.object_path !== "string" || !isOrderAttachmentPath(entry.object_path) || !entry.object_path.startsWith(`${tenantId}/${orderId}/`) ||
            typeof entry.categoria !== "string" || !ORDER_ATTACHMENT_CATEGORIES.some(category => category === entry.categoria) ||
            typeof entry.nome_arquivo !== "string" || [...entry.nome_arquivo].length < 1 || [...entry.nome_arquivo].length > 180 ||
            !(entry.descricao === null || typeof entry.descricao === "string") ||
            typeof entry.content_type !== "string" || !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(entry.content_type) ||
            !Number.isInteger(entry.size_bytes) || Number(entry.size_bytes) < 1 || Number(entry.size_bytes) > MAX_BYTES ||
            typeof entry.created_at !== "string" || !Number.isFinite(Date.parse(entry.created_at))) throw new CoreAttachmentError("Resposta de anexos inválida.");
        return { ...entry, source } as unknown as CoreAttachment;
      });
      const legacy = validateItems(payload.data.items, "legacy");
      if (import.meta.env.VITE_DEV_DB_ATTACHMENTS !== "core") return legacy;
      const managedResponse = await request("/v1/dev-order-attachments/list", { tenantId, orderId }, signal);
      const managed: unknown = await managedResponse.json().catch(() => null);
      if (!object(managed) || !object(managed.data) || !Array.isArray(managed.data.items) || managed.data.items.length > 100) throw new CoreAttachmentError("Resposta de anexos inválida.");
      return [...legacy, ...validateItems(managed.data.items, "postgres")].sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
    async read(attachment: CoreAttachment, tenantId: string, signal?: AbortSignal): Promise<Blob> {
      const path = attachment.object_path, orderId = attachment.ordem_servico_id;
      if (!UUID.test(tenantId) || !UUID.test(orderId) || !UUID.test(attachment.id) || !isOrderAttachmentPath(path) ||
          !path.startsWith(`${tenantId}/${orderId}/`)) throw new CoreAttachmentError("Referência de anexo inválida.", 400);
      if (attachment.source !== "legacy" && (attachment.source !== "postgres" || import.meta.env.VITE_DEV_DB_ATTACHMENTS !== "core")) throw new CoreAttachmentError("Anexo indisponível.", 400);
      const response = attachment.source === "postgres"
        ? await request("/v1/dev-order-attachments/read", { tenantId, orderId, attachmentId: attachment.id }, signal)
        : await request("/v1/files/read", { bucket: "order-attachments", path }, signal);
      const contentLength = Number(response.headers.get("content-length"));
      if (!Number.isSafeInteger(contentLength) || contentLength < 1 || contentLength > MAX_BYTES || response.headers.get("content-type")?.split(";")[0] !== "application/octet-stream") throw new CoreAttachmentError("Resposta de anexo inválida.");
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength !== contentLength) throw new CoreAttachmentError("Resposta de anexo inválida.");
      return new Blob([bytes], { type: "application/octet-stream" });
    },
    async pending(tenantId: string, orderId: string, signal?: AbortSignal): Promise<string | null> {
      if (!UUID.test(tenantId) || !UUID.test(orderId)) throw new CoreAttachmentError("Referência inválida.", 400);
      const response = await request("/v1/dev-order-attachments/pending", { tenantId, orderId }, signal);
      const value: unknown = await response.json().catch(() => null);
      if (!object(value) || !object(value.data) || !(value.data.requestId === null ||
        (typeof value.data.requestId === "string" && UUID.test(value.data.requestId)))) throw new CoreAttachmentError("Resposta de anexo inválida.");
      return value.data.requestId as string | null;
    },
    async reserve(tenantId: string, orderId: string, requestId: string, signal?: AbortSignal): Promise<void> {
      if (![tenantId,orderId,requestId].every(value => UUID.test(value))) throw new CoreAttachmentError("Referência inválida.", 400);
      const response = await request("/v1/dev-order-attachments/reserve", { tenantId, orderId, requestId }, signal);
      const value: unknown = await response.json().catch(() => null);
      if (!object(value) || !object(value.data) || value.data.requestId !== requestId) throw new CoreAttachmentError("Resposta de anexo inválida.");
    },
    async resolve(tenantId: string, orderId: string, requestId: string, signal?: AbortSignal): Promise<"committed" | "cancelled"> {
      if (![tenantId,orderId,requestId].every(value => UUID.test(value))) throw new CoreAttachmentError("Referência inválida.", 400);
      const response = await request("/v1/dev-order-attachments/resolve", { tenantId, orderId, requestId }, signal);
      const value: unknown = await response.json().catch(() => null);
      if (!object(value) || !object(value.data) ||
        !((value.data.outcome === "cancelled" && value.data.attachmentId === null) ||
          (value.data.outcome === "committed" && typeof value.data.attachmentId === "string" && UUID.test(value.data.attachmentId)))) throw new CoreAttachmentError("Resposta de anexo inválida.");
      return value.data.outcome as "committed" | "cancelled";
    },
    async upload(input: { tenantId: string; orderId: string; requestId: string; category: OrderAttachmentCategory; description: string; file: File }, signal?: AbortSignal) {
      if (import.meta.env.VITE_DEV_DB_ATTACHMENTS !== "core" || !UUID.test(input.tenantId) || !UUID.test(input.orderId) || !UUID.test(input.requestId) ||
          !ORDER_ATTACHMENT_CATEGORIES.some(category => category === input.category) || input.description.length > 2000) throw new CoreAttachmentError("Parâmetros de anexo inválidos.", 400);
      const type = validateOrderAttachmentFile(input.file), filename = sanitizeOrderAttachmentFileName(input.file.name);
      const bytes = new Uint8Array(await input.file.arrayBuffer());
      if (signal?.aborted) throw new DOMException("Operação cancelada.", "AbortError");
      let binary = "";
      for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
      const response = await request("/v1/dev-order-attachments/upload", { tenantId: input.tenantId, orderId: input.orderId, requestId: input.requestId,
        category: input.category, filename, description: input.description.trim() || null, contentType: type, data: btoa(binary) }, signal);
      const payload: unknown = await response.json().catch(() => null);
      if (!object(payload) || !object(payload.data) || typeof payload.data.id !== "string" || !UUID.test(payload.data.id) ||
          typeof payload.data.object_path !== "string" || !isOrderAttachmentPath(payload.data.object_path) ||
          !payload.data.object_path.startsWith(`${input.tenantId}/${input.orderId}/${input.category}/`) || typeof payload.data.idempotent !== "boolean") throw new CoreAttachmentError("Resposta de anexo inválida.");
      return payload.data;
    },
  };
}
