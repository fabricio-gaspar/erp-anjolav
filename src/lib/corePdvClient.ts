import type { createCoreAuthClient } from "./coreAuthClient";
import type { CustomerSearchArea } from "./coreCustomerClient";
import type { PdvSaleRequest } from "./pdvSale";
import type { PdvManualPayment } from "./pdvPayment";

type Scope = { tenantId: string; area: CustomerSearchArea };
export type PdvOrder = { id: string; numero: string; created_at: string; status: string; valor_total: string; valor_pago: string; status_pagamento: string; cliente: { razao_social: string; nome_fantasia: string | null } };
export type PdvItem = { id: string; quantidade: string; posicao_prateleira: string | null; produto: { nome: string; codigo: string | null } | null };
export type CatalogItem = { id: string; nome: string; codigo: string | null; unidade: string | null };
export type StoragePosition = { id: string; tipo: "cabideiro" | "balcao" | "prateleira"; codigo: string; nome_exibicao: string; ordem: number; ativo: boolean };
export type PositionValues = Omit<StoragePosition, "id">;
export type OpenCashRegister = { id: string; identificador_caixa: string; data_abertura: string };
export type PdvReceiptRequest = { orderId: string; cashRegisterId: string; moment: "ENTRADA" | "RETIRADA"; payment: PdvManualPayment | PdvManualPayment[]; idempotencyKey: string };
type Cursor = { createdAt: string; id: string };
export class CorePdvError extends Error {
  readonly status: number | null;
  readonly uncertain: boolean;
  constructor(message: string, status: number | null, uncertain: boolean) { super(message); this.status = status; this.uncertain = uncertain; }
}
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const uuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
// A indicação do navegador não comprova que a API está acessível. A ausência
// de rede, porém, impede começar uma escrita que não pode ser reconciliada.
export const pdvBrowserOnline = () => typeof navigator !== "undefined" && navigator.onLine === true;
const uncertainWriteStatus = (status: number) => [408, 409, 425, 429].includes(status) || status >= 500;

export function createCorePdvClient(baseUrl: string, auth: Pick<ReturnType<typeof createCoreAuthClient>, "getAccessToken">) {
  async function post(path: string, input: object, mutation = false, signal?: AbortSignal): Promise<Record<string, unknown>> {
    if (mutation && !pdvBrowserOnline()) throw new CorePdvError("Sem conexão: operações do PDV não são registradas nem enfileiradas offline.", null, false);
    const token = auth.getAccessToken();
    if (!token) throw new CorePdvError("Entre novamente para continuar.", 401, false);
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(input), signal });
    } catch { throw new CorePdvError("Falha de conexão com a API.", null, mutation); }
    let payload: unknown;
    try { payload = await response.json(); } catch { throw new CorePdvError("Resposta inválida da API.", response.status, mutation && (response.ok || uncertainWriteStatus(response.status))); }
    if (!response.ok) {
      const error = object(payload) && object(payload.error) ? payload.error : null;
      throw new CorePdvError(typeof error?.message === "string" && error.message.length <= 500 ? error.message : "Operação indisponível.", response.status, mutation && uncertainWriteStatus(response.status));
    }
    if (!object(payload) || !object(payload.data)) throw new CorePdvError("Resposta inválida da API.", response.status, mutation);
    return payload.data;
  }
  const invalid = () => new CorePdvError("Resposta inválida da API.", null, false);
  return {
    async capacity(scope: Scope, deliveryDate: string) {
      const data = await post("/v1/pdv/capacity", { ...scope, deliveryDate });
      const value = data.capacity;
      if (data.success !== true || !object(value) || value.area !== scope.area || value.date !== deliveryDate ||
          typeof value.configured !== "boolean" || !finite(value.reserved) || value.reserved < 0 ||
          (value.configured ? !finite(value.limit) || value.limit <= 0 || !finite(value.available) || value.available < 0 ||
            Math.abs(value.available - Math.max(value.limit - value.reserved, 0)) > 0.000001 :
            value.limit !== null || value.available !== null || value.reserved !== 0)) throw invalid();
      return value as { area: CustomerSearchArea; date: string; configured: boolean; limit: number | null; reserved: number; available: number | null };
    },
    async listPayments(scope: Scope, orderId: string) {
      const data = await post("/v1/pdv/payments/list", { ...scope, orderId });
      if (data.success !== true || !Array.isArray(data.payments) || !data.payments.every((p: unknown) =>
        object(p) && uuid(p.id) && finite(p.valor) && typeof p.metodo === "string" && typeof p.status === "string" &&
        typeof p.momento === "string" && typeof p.created_at === "string" && Number.isFinite(Date.parse(p.created_at)) &&
        typeof p.canReverse === "boolean" && typeof p.canEdit === "boolean")) throw invalid();
      return data.payments as import("@/hooks/usePdvPayments").PdvPaymentSummary[];
    },
    async customerCreditSummary(scope: Scope, clientId: string) {
      const data = await post("/v1/pdv/customers/credit-summary", { ...scope, clientId });
      if (data.success !== true || !object(data.credit) || !finite(data.credit.saldo) || !Array.isArray(data.credit.lancamentos) ||
          !data.credit.lancamentos.every((entry: unknown) => object(entry) && uuid(entry.id) && typeof entry.tipo === "string" &&
            finite(entry.valor) && finite(entry.saldoApos) && typeof entry.descricao === "string" &&
            typeof entry.criadoEm === "string" && Number.isFinite(Date.parse(entry.criadoEm)))) throw invalid();
      return data.credit as unknown as import("@/hooks/usePdvPayments").PdvCustomerCreditSummary;
    },
    async openCashRegisters(scope: Scope) {
      const data = await post("/v1/pdv/cash-registers/open", scope);
      if (!Array.isArray(data.items) || data.items.length > 100 || !data.items.every((item: unknown) =>
        object(item) && uuid(item.id) && typeof item.identificador_caixa === "string" && item.identificador_caixa.length > 0 &&
        typeof item.data_abertura === "string" && Number.isFinite(Date.parse(item.data_abertura)))) throw invalid();
      return data.items as OpenCashRegister[];
    },
    async search(scope: Scope, term: string, cursor?: Cursor) {
      const data = await post("/v1/pdv/orders/search", { ...scope, term, ...(cursor ? { cursor } : {}) });
      if (!Array.isArray(data.items) || data.items.length > 30 || !data.items.every((x: unknown) => object(x) && uuid(x.id) && typeof x.numero === "string" && typeof x.created_at === "string" && typeof x.status === "string" && object(x.cliente) && typeof x.cliente.razao_social === "string") ||
          !(data.next === null || (object(data.next) && typeof data.next.createdAt === "string" && uuid(data.next.id)))) throw invalid();
      return { items: data.items as PdvOrder[], next: data.next as Cursor | null };
    },
    async items(scope: Scope, orderId: string, afterId?: string) {
      const data = await post("/v1/pdv/orders/items", { ...scope, orderId, ...(afterId ? { afterId } : {}) });
      if (!Array.isArray(data.items) || data.items.length > 100 || !data.items.every((x: unknown) => object(x) && uuid(x.id) && typeof x.quantidade === "string" && (x.produto === null || (object(x.produto) && typeof x.produto.nome === "string"))) || !(data.next === null || uuid(data.next))) throw invalid();
      return { items: data.items as PdvItem[], next: data.next as string | null };
    },
    async storagePositions(scope: Scope, action: "list" | "manage-list", page = 1) {
      const data = await post("/v1/pdv/storage-positions", { ...scope, action, page });
      if (!Array.isArray(data.items) || data.items.length > 200 || typeof data.hasMore !== "boolean" || !data.items.every((v: unknown) =>
        object(v) && uuid(v.id) && ["cabideiro","balcao","prateleira"].includes(String(v.tipo)) && typeof v.codigo === "string" &&
        typeof v.nome_exibicao === "string" && Number.isSafeInteger(v.ordem) && typeof v.ativo === "boolean")) throw invalid();
      return { items: data.items as StoragePosition[], hasMore: data.hasMore };
    },
    async storageOccupancy(scope: Scope, positionIds: string[]) {
      const data = await post("/v1/pdv/storage-occupancy", { ...scope, positionIds });
      if (!Array.isArray(data.items) || data.items.length > positionIds.length || !data.items.every((v: unknown) => object(v) && uuid(v.id) && positionIds.includes(v.id) && typeof v.total === "string" && /^\d+$/.test(v.total))) throw invalid();
      return data.items as { id:string; total:string }[];
    },
    async changeStoragePosition(scope: Scope, change: { action: "create"; values: PositionValues } | { action: "update"; id: string; values: PositionValues; expected: PositionValues } | { action: "delete"; id: string; expected: PositionValues } | { action: "seed" }) {
      const result = await post("/v1/pdv/storage-positions", { ...scope, ...change }, true);
      if (change.action === "seed" ? !Number.isSafeInteger(result.count) || Number(result.count) < 0 : !object(result.item) || !uuid(result.item.id))
        throw new CorePdvError("Resposta inválida; confira o catálogo antes de repetir.", null, true);
      return result;
    },
    async position(scope: Scope, orderId: string, itemId: string, position: string | null) {
      const result = await post("/v1/pdv/orders/position", { ...scope, orderId, itemId, position }, true);
      if (result.orderId !== orderId || typeof result.allItemsPositioned !== "boolean" || typeof result.readyForCustomer !== "boolean")
        throw new CorePdvError("Resposta inválida; confira o ROL antes de repetir.", null, true);
      return result;
    },
    async products(scope: Scope, term: string) {
      const data = await post("/v1/catalog/services/search", { ...scope, term, page: 1, pageSize: 25 });
      if (!Array.isArray(data.items) || data.items.length > 25 || !data.items.every((x: unknown) => object(x) && uuid(x.id) && typeof x.nome === "string")) throw invalid();
      return { items: data.items as CatalogItem[], hasMore: data.hasMore === true };
    },
    async create(scope: Scope, input: PdvSaleRequest) {
      const result = await post("/v1/pdv/orders/create", { ...scope, ...input }, true);
      if (!object(result.order) || !uuid(result.order.id)) throw new CorePdvError("Resposta de lançamento inválida; consulte o ROL.", null, true);
      return result;
    },
    async offlineReady(scope: Scope, expectedActorId: string) {
      const data = await post("/v1/pdv/offline/ready", { ...scope, expectedActorId });
      if (data.ready !== true) throw invalid();
    },
    async offlineCreate(scope: Scope, expectedActorId: string, input: PdvSaleRequest) {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 30_000);
      try {
        const result = await post("/v1/pdv/offline/orders/create", { ...scope, ...input, expectedActorId }, true, controller.signal);
        if (!object(result.order) || !uuid(result.order.id) || typeof result.reconciled !== "boolean") {
          throw new CorePdvError("Resposta inválida; a operação permanecerá pendente.", null, true);
        }
        return result;
      } finally { window.clearTimeout(timer); }
    },
    async receive(scope: Scope, input: PdvReceiptRequest) {
      const result = await post("/v1/pdv/orders/receive", { ...scope, ...input }, true);
      if (Array.isArray(input.payment)) {
        if (!Array.isArray(result.payments) || result.payments.length !== input.payment.length ||
            !result.payments.every((entry: unknown) => object(entry) && uuid(entry.paymentId)) ||
            new Set(result.payments.map((entry: { paymentId: string }) => entry.paymentId)).size !== input.payment.length ||
            !object(result.summary)) throw new CorePdvError("Resposta de pagamento inválida; confira o ROL e o caixa.", null, true);
      } else if (!uuid(result.paymentId)) throw new CorePdvError("Resposta de pagamento inválida; confira o ROL e o caixa.", null, true);
      return result;
    },
    async receiveDomestic(scope: Scope, input: PdvReceiptRequest) {
      const result = await post("/v1/pdv/domestic/orders/receive", { ...scope, ...input }, true);
      if (Array.isArray(input.payment)) {
        if (!Array.isArray(result.payments) || result.payments.length !== input.payment.length ||
            !result.payments.every((entry: unknown) => object(entry) && uuid(entry.paymentId)) ||
            new Set(result.payments.map((entry: { paymentId: string }) => entry.paymentId)).size !== input.payment.length ||
            !object(result.summary)) throw new CorePdvError("Resposta de pagamento inválida; confira o ROL e o caixa.", null, true);
      } else if (!uuid(result.paymentId)) throw new CorePdvError("Resposta de pagamento inválida; confira o ROL e o caixa.", null, true);
      return result;
    },
    async close(scope: Scope, orderId: string) {
      const result = await post("/v1/pdv/orders/close", { ...scope, orderId }, true);
      if (result.id !== orderId || result.status !== "entregue") throw new CorePdvError("Resposta de baixa inválida; confira o ROL.", null, true);
      return result;
    },
  };
}
