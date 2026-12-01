import type { createCoreAuthClient } from "./coreAuthClient";

export type StockArea = "residencial" | "industrial" | "central";
export type StockScope = { tenantId: string; area: StockArea };
export type StockPageInput = StockScope & { term: string; page: number; pageSize: number };
export type StockRow = { product_id: string; product_name: string; categoria: string | null; unidade: string | null; product_active: boolean; minimum_quantity: string; location_id: string; location_code: string; location_name: string; location_active: boolean; quantity: string; version: number };
export type StockHistoryRow = { id: string; product_id: string; location_id: string; actor_id: string; type: "entrada" | "saida"; quantity: string; reason: string; before_quantity: string; after_quantity: string; created_at: string; product_name: string };
export type StockMovement = StockScope & { productId: string; locationId: string; type: "entrada" | "saida"; quantity: string; reason: string; idempotencyKey: string };
export type StockPage<T> = { items: T[]; total: number; page: number; pageSize: number };
export type StockReceipt = { id: string; productId: string; locationId: string; type: "entrada" | "saida"; quantity: string; before: string; after: string; createdAt: string; idempotent: boolean };

export class CoreStockError extends Error {
  constructor(message: string, readonly status: number | null) { super(message); }
}
const obj = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const uuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const decimal = (value: unknown): value is string => typeof value === "string" && /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) && value.length <= 40;
const stamp = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
const nullableText = (value: unknown): value is string | null => value === null || typeof value === "string";
const invalid = () => new CoreStockError("Resposta inválida da API de estoque.", null);
const row = (x: unknown): x is StockRow => obj(x) && uuid(x.product_id) && typeof x.product_name === "string" &&
  nullableText(x.categoria) && nullableText(x.unidade) && typeof x.product_active === "boolean" && decimal(x.minimum_quantity) &&
  uuid(x.location_id) && typeof x.location_code === "string" && typeof x.location_name === "string" &&
  typeof x.location_active === "boolean" && decimal(x.quantity) && Number.isSafeInteger(x.version) && Number(x.version) >= 0;
const historyRow = (x: unknown): x is StockHistoryRow => obj(x) && uuid(x.id) && uuid(x.product_id) && uuid(x.location_id) &&
  uuid(x.actor_id) && (x.type === "entrada" || x.type === "saida") && decimal(x.quantity) && typeof x.reason === "string" &&
  decimal(x.before_quantity) && decimal(x.after_quantity) && stamp(x.created_at) && typeof x.product_name === "string";

export function createCoreStockClient(baseUrl: string, auth: Pick<ReturnType<typeof createCoreAuthClient>, "getAccessToken">) {
  async function post(path: string, input: object, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const token = auth.getAccessToken();
    if (!token) throw new CoreStockError("Entre novamente para continuar.", 401);
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(input) });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new CoreStockError("Falha de conexão com a API de estoque.", null);
    }
    let payload: unknown;
    try { payload = await response.json(); } catch { throw invalid(); }
    if (!response.ok) {
      const error = obj(payload) && obj(payload.error) ? payload.error : null;
      throw new CoreStockError(typeof error?.message === "string" && error.message.length <= 500 ? error.message : "Estoque indisponível.", response.status);
    }
    if (!obj(payload) || !obj(payload.data)) throw invalid();
    return payload.data;
  }
  function page<T>(data: Record<string, unknown>, input: StockPageInput, check: (x: unknown) => x is T): StockPage<T> {
    if (!Array.isArray(data.items) || data.items.length > input.pageSize || !data.items.every(check) ||
        !Number.isSafeInteger(data.total) || Number(data.total) < 0 || data.page !== input.page || data.pageSize !== input.pageSize) throw invalid();
    return { items: data.items as T[], total: Number(data.total), page: input.page, pageSize: input.pageSize };
  }
  return {
    async search(input: StockPageInput, signal?: AbortSignal) { return page(await post("/v1/stock/search", input, signal), input, row); },
    async history(input: StockPageInput, signal?: AbortSignal) { return page(await post("/v1/stock/history", input, signal), input, historyRow); },
    async move(input: StockMovement): Promise<StockReceipt> {
      const x = await post("/v1/stock/movements", input);
      if (!uuid(x.id) || x.productId !== input.productId || x.locationId !== input.locationId || x.type !== input.type ||
          !decimal(x.quantity) || Number(x.quantity) !== Number(input.quantity) || !decimal(x.before) || !decimal(x.after) ||
          !stamp(x.createdAt) || typeof x.idempotent !== "boolean") throw invalid();
      return x as StockReceipt;
    },
  };
}
