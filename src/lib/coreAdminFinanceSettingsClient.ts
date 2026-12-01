import type { createCoreAuthClient } from "./coreAuthClient";
export type FinanceKind = "category" | "center";
export type FinanceValues = { nome: string; ativo: boolean } & ({ tipo: "receita" | "despesa"; cor: string | null; ordem: number } | { descricao: string | null });
export type FinanceItem = FinanceValues & { id: string; created_at: string; updated_at: string };
export class FinanceSettingsError extends Error { constructor(message: string, readonly status: number | null) { super(message); } }
const obj = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === "object" && !Array.isArray(x);
const uuid = (x: unknown) => typeof x === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
function item(x: unknown, kind: FinanceKind): FinanceItem {
  if (!obj(x) || !uuid(x.id) || typeof x.nome !== "string" || typeof x.ativo !== "boolean" || typeof x.created_at !== "string" || typeof x.updated_at !== "string" ||
    (kind === "category" ? !["receita", "despesa"].includes(String(x.tipo)) || !(x.cor === null || typeof x.cor === "string") || !Number.isInteger(x.ordem) : !(x.descricao === null || typeof x.descricao === "string"))) throw new FinanceSettingsError("Resposta inválida da API.", null);
  return x as FinanceItem;
}
export function createCoreAdminFinanceSettingsClient(baseUrl: string, auth: Pick<ReturnType<typeof createCoreAuthClient>, "getAccessToken">) {
  async function call(body: object, mutation = false): Promise<Record<string, unknown>> {
    const token = auth.getAccessToken();
    if (!token) throw new FinanceSettingsError("Entre novamente.", 401);
    const uncertain = () => new FinanceSettingsError("Não foi possível confirmar a alteração. Consulte novamente antes de repetir.", null);
    let response: Response;
    try { response = await fetch(`${baseUrl}/v1/admin/finance-settings`, { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }); }
    catch { throw mutation ? uncertain() : new FinanceSettingsError("Falha ao consultar configurações.", null); }
    let data: unknown;
    try { data = await response.json(); } catch { throw mutation ? uncertain() : new FinanceSettingsError("Resposta inválida da API.", null); }
    if (!response.ok) {
      if (mutation && (response.status >= 500 || [408, 425, 429].includes(response.status))) throw uncertain();
      const detail = obj(data) && obj(data.error) ? data.error : null;
      throw new FinanceSettingsError(typeof detail?.message === "string" && detail.message.length <= 500 ? detail.message : "Operação indisponível.", response.status);
    }
    if (!obj(data) || !obj(data.data)) throw mutation ? uncertain() : new FinanceSettingsError("Resposta inválida da API.", null);
    return data.data;
  }
  return {
    async list(tenantId: string, kind: FinanceKind, page: number) {
      const data = await call({ tenantId, kind, page, action: "list" });
      if (!Array.isArray(data.items) || data.items.length > 100 || data.page !== page || typeof data.hasMore !== "boolean") throw new FinanceSettingsError("Resposta inválida da API.", null);
      return { items: data.items.map(x => item(x, kind)), hasMore: data.hasMore };
    },
    async save(tenantId: string, kind: FinanceKind, values: FinanceValues, previous?: FinanceItem) {
      const fields = kind === "category" ? ["nome", "tipo", "cor", "ordem", "ativo"] : ["nome", "descricao", "ativo"];
      const expected = previous && Object.fromEntries(fields.map(key => [key, (previous as unknown as Record<string, unknown>)[key]]));
      const data = await call({ tenantId, kind, action: previous ? "update" : "create", values, ...(previous ? { id: previous.id, expected } : {}) }, true);
      try { return item(data.item, kind); } catch { throw new FinanceSettingsError("Resposta inválida. Consulte novamente antes de repetir.", null); }
    },
  };
}
