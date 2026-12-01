import type { createCoreAuthClient } from "./coreAuthClient";
import type { CustomerSearchArea } from "./coreCustomerClient";
import type { ProductionStage } from "./productionWorkflow";

type Scope = { tenantId: string; area: CustomerSearchArea };
type Page<T> = { items: T[]; next: string | null };
export type ProductionOrder = { id: string; numero: string; status: ProductionStage; data_previsao_entrega: string | null; razao_social: string; nome_fantasia: string | null };
export type ProductionBatch = { id: string; numero_lote: string; status: string; etapa_atual: string | null; created_at: string };
export type ProductionItem = { id: string; produto_id: string; quantidade: string; posicao_prateleira: string | null; quantidade_retida: string | null; quantidade_retrabalho: string | null };
export type ProductionHistory = { id: string; ordem_servico_id: string; etapa_anterior: string | null; etapa_nova: string; created_at: string };
export class CoreProductionError extends Error {
  constructor(message: string, readonly status: number | null, readonly uncertain: boolean) { super(message); }
}
const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const uuid = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const str = (x: unknown): x is string => typeof x === "string";
const nullable = (x: unknown): x is string | null => x === null || str(x);
const stages = new Set(["retirada", "separacao", "lavagem", "secagem", "passadoria", "embalagem", "expedicao"]);
export const productionOnline = () => typeof navigator !== "undefined" && navigator.onLine === true;

export function createCoreProductionClient(baseUrl: string, auth: Pick<ReturnType<typeof createCoreAuthClient>, "getAccessToken">) {
  async function post(path: string, input: object, mutation = false, signal?: AbortSignal): Promise<Record<string, unknown>> {
    if (mutation && !productionOnline()) throw new CoreProductionError("Sem conexão: a operação não foi enviada.", null, false);
    const token = auth.getAccessToken();
    if (!token) throw new CoreProductionError("Entre novamente para continuar.", 401, false);
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(input), signal });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new CoreProductionError("Falha de conexão com a API.", null, mutation);
    }
    const uncertain = mutation && ([408, 409, 425, 429].includes(response.status) || response.status >= 500);
    let payload: unknown;
    try { payload = await response.json(); }
    catch { throw new CoreProductionError("Resposta inválida da API.", response.status, mutation && (response.ok || uncertain)); }
    if (!response.ok) {
      const error = obj(payload) && obj(payload.error) ? payload.error : null;
      throw new CoreProductionError(str(error?.message) && error.message.length <= 500 ? error.message : "Operação indisponível.", response.status, uncertain);
    }
    if (!obj(payload) || !obj(payload.data)) throw new CoreProductionError("Resposta inválida da API.", response.status, mutation);
    return payload.data;
  }
  function page<T>(data: Record<string, unknown>, valid: (x: unknown) => boolean): Page<T> {
    if (!Array.isArray(data.items) || data.items.length > 100 || !data.items.every(valid) || !(data.next === null || uuid(data.next))) {
      throw new CoreProductionError("Resposta de consulta inválida.", null, false);
    }
    return { items: data.items as T[], next: data.next as string | null };
  }
  const cursor = (afterId?: string | null) => afterId ? { afterId } : {};
  return {
    async orders(scope: Scope, stage: ProductionStage | null, afterId?: string | null, signal?: AbortSignal) {
      const data = await post("/v1/production/orders", { ...scope, stage, ...cursor(afterId) }, false, signal);
      return page<ProductionOrder>(data, x => obj(x) && uuid(x.id) && str(x.numero) && str(x.status) && stages.has(x.status) && nullable(x.data_previsao_entrega) && str(x.razao_social) && nullable(x.nome_fantasia));
    },
    async batches(scope: Scope, afterId?: string | null, signal?: AbortSignal) {
      const data = await post("/v1/production/batches", { ...scope, ...cursor(afterId) }, false, signal);
      return page<ProductionBatch>(data, x => obj(x) && uuid(x.id) && str(x.numero_lote) && str(x.status) && nullable(x.etapa_atual) && str(x.created_at));
    },
    async items(scope: Scope, orderId: string, afterId?: string | null, signal?: AbortSignal) {
      const data = await post("/v1/production/items", { ...scope, orderId, ...cursor(afterId) }, false, signal);
      return page<ProductionItem>(data, x => obj(x) && uuid(x.id) && uuid(x.produto_id) && str(x.quantidade) && nullable(x.posicao_prateleira) && nullable(x.quantidade_retida) && nullable(x.quantidade_retrabalho));
    },
    async history(scope: Scope, orderId: string, afterId?: string | null, signal?: AbortSignal) {
      const data = await post("/v1/production/stages", { ...scope, orderId, ...cursor(afterId) }, false, signal);
      return page<ProductionHistory>(data, x => obj(x) && uuid(x.id) && x.ordem_servico_id === orderId && nullable(x.etapa_anterior) && str(x.etapa_nova) && str(x.created_at));
    },
    async advance(scope: Scope, input: { orderIds: string[]; expectedStage: ProductionStage; nextStage: ProductionStage; resource: string | null; idempotencyKey: string }) {
      const data = await post("/v1/production/advance", { ...scope, ...input }, true);
      if (data.orderCount !== input.orderIds.length || data.idempotent !== false) throw new CoreProductionError("Resposta de avanço inválida; confira os ROLs.", null, true);
      return data;
    },
    async position(scope: Scope, input: { orderId: string; itemId: string; position: string | null }) {
      const data = await post("/v1/production/position", { ...scope, ...input }, true);
      if (data.orderId !== input.orderId) throw new CoreProductionError("Resposta de posição inválida; confira o item.", null, true);
      return data;
    },
  };
}
