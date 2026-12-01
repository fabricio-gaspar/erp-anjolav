import type { createCoreAuthClient } from "./coreAuthClient";
import type { Produto, ProdutoInsert } from "@/hooks/useProdutos";

export type CatalogArea = "central" | "industrial" | "residencial";
export type CatalogScope = { tenantId: string; area: CatalogArea };
export type CatalogSearch = CatalogScope & { term: string; page: number; pageSize: number; status: string; category: string; businessUnit: string; letter: string };
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const uuid = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const nullableText = (x: unknown) => x === null || typeof x === "string";
const invalid = () => new Error("Resposta inválida da API de catálogo.");
function product(x: unknown): Produto {
  if (!object(x) || !uuid(x.id) || typeof x.nome !== "string" || ![x.codigo,x.descricao,x.unidade,x.unidade_negocio,x.categoria,x.porte,x.processo_lavagem,x.cor,x.composicao,x.instrucoes_especiais].every(nullableText) ||
      typeof x.status !== "string" || !Array.isArray(x.tabelas_preco) || !x.tabelas_preco.every(v => ["padrao", "personalizada", "cesto"].includes(v)) ||
      typeof x.created_at !== "string" || typeof x.updated_at !== "string" || (x.requer_secadora !== null && typeof x.requer_secadora !== "boolean")) throw invalid();
  const number = (v: unknown, nullable = false): number | null => {
    if (nullable && v === null) return null;
    if ((typeof v !== "number" && (typeof v !== "string" || !/^-?\d+(?:\.\d+)?$/.test(v))) || !Number.isFinite(Number(v))) throw invalid();
    return Number(v);
  };
  return { ...x, preco: number(x.preco), peso_medio_kg: number(x.peso_medio_kg, true), tempo_processo_min: number(x.tempo_processo_min, true), temperatura_maxima: number(x.temperatura_maxima, true) } as Produto;
}
export function createCoreCatalogClient(origin: string, auth: Pick<ReturnType<typeof createCoreAuthClient>, "getAccessToken">) {
  const url = new URL(origin);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash || !(url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) throw new Error("Origem da API inválida.");
  async function post(path: string, input: object, signal?: AbortSignal) {
    const token = auth.getAccessToken(); if (!token) throw Object.assign(new Error("Entre novamente."), { status: 401 });
    let response: Response;
    try { response = await fetch(`${url.origin}${path}`, { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(input) }); }
    catch (error) { if (signal?.aborted) throw error; throw new Error("Não foi possível conectar ao catálogo. Confira o resultado antes de repetir uma alteração."); }
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) throw Object.assign(new Error(response.status === 409 ? "Conflito no catálogo. Confira os dados." : "Catálogo indisponível ou acesso não autorizado."), { status: response.status });
    if (!object(payload) || !object(payload.data)) throw invalid();
    return payload.data;
  }
  return {
    async search(input: CatalogSearch, signal?: AbortSignal) {
      const data = await post("/v1/catalog/products/search", input, signal);
      if (!Array.isArray(data.items) || data.items.length > input.pageSize || !Number.isSafeInteger(data.total) || Number(data.total) < 0 || data.page !== input.page || data.pageSize !== input.pageSize || typeof data.hasMore !== "boolean") throw invalid();
      return { items: data.items.map(product), total: Number(data.total), hasMore: data.hasMore };
    },
    async save(scope: CatalogScope, data: ProdutoInsert, productId?: string) {
      const result = await post("/v1/catalog/products/save", { ...scope, product: data, ...(productId ? { productId } : {}) });
      const item = product(result.product); if (productId && item.id !== productId) throw invalid(); return item;
    },
    async status(scope: CatalogScope, productId: string, status: "ativo" | "inativo") {
      const result = await post("/v1/catalog/products/status", { ...scope, productId, status });
      const item = product(result.product); if (item.id !== productId || item.status !== status) throw invalid(); return item;
    },
  };
}
