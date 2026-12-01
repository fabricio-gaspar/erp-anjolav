import type { createCoreAuthClient } from "./coreAuthClient";

type Period = { tenantId: string; start: string; end: string; page: number; size: number };
type Page<T> = { items: T[]; total: number | null };
type Decimal = string | number | null;
export type BillingClient = { cliente_id: string; razao_social: string; cpf_cnpj: string | null; movimentos: number; faturaveis: number; nao_faturaveis: number; valor_faturavel: Decimal };
export type BillingRoll = { ordem_id: string; numero: string; data_retirada: string | null; status: string; condicao_pagamento: string | null; valor_total: Decimal; valor_pago: Decimal; motivo_bloqueio: string | null };
export type BillingInvoice = { id: string; razao_social: string; periodo_inicio: string; periodo_fim: string; valor_total: Decimal; valor_pago: Decimal; status: string; status_pagamento: string | null; data_vencimento: string | null };
export class CoreIndustrialBillingError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null) { super(message); this.status = status; }
}
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string";
const nullableText = (value: unknown) => value === null || text(value);
const decimal = (value: unknown) => value === null || (typeof value === "number" && Number.isFinite(value)) || (text(value) && /^-?\d+(?:\.\d+)?$/.test(value));
const count = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0;
const uuid = (value: unknown) => text(value) && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export function validBillingPeriod(start: string, end: string): boolean {
  const parse = (value: string) => {
    if (value.startsWith("0000-") || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
    const time = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : NaN;
  };
  const first = parse(start), last = parse(end);
  return Number.isFinite(first) && Number.isFinite(last) && first <= last && last - first <= 366 * 86400000;
}

export function createCoreIndustrialBillingClient(baseUrl: string, auth: Pick<ReturnType<typeof createCoreAuthClient>, "getAccessToken">, fetchImpl: typeof fetch = fetch) {
  async function query<T>(path: string, input: Period & { clientId?: string }, valid: (value: unknown) => boolean, signal?: AbortSignal): Promise<Page<T>> {
    const token = auth.getAccessToken();
    if (!token) throw new CoreIndustrialBillingError("Entre novamente para continuar.", 401);
    if (!uuid(input.tenantId) || !validBillingPeriod(input.start, input.end) ||
        !Number.isInteger(input.page) || input.page < 1 || input.page > 10000 ||
        !Number.isInteger(input.size) || input.size < 1 || input.size > 100 ||
        (input.clientId !== undefined && !uuid(input.clientId))) {
      throw new CoreIndustrialBillingError("Parâmetros de faturamento inválidos.", 400);
    }
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(input), signal });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new CoreIndustrialBillingError("Não foi possível conectar à API.", null);
    }
    let payload: unknown;
    try { payload = await response.json(); } catch { throw new CoreIndustrialBillingError("Resposta inválida da API.", response.status); }
    if (!response.ok) {
      const error = object(payload) && object(payload.error) ? payload.error : null;
      throw new CoreIndustrialBillingError(text(error?.message) && error.message.length <= 500 ? error.message : "Consulta indisponível.", response.status);
    }
    if (!object(payload) || !object(payload.data) || !Array.isArray(payload.data.items) || payload.data.items.length > input.size || !payload.data.items.every(valid) || !(payload.data.total === null || count(payload.data.total))) throw new CoreIndustrialBillingError("Resposta inválida da API.", response.status);
    return { items: payload.data.items as T[], total: payload.data.total as number | null };
  }
  return {
    clients: (input: Period, signal?: AbortSignal) => query<BillingClient>("/v1/industrial-billing/clients", input, x => object(x) && uuid(x.cliente_id) && text(x.razao_social) && nullableText(x.cpf_cnpj) && count(x.movimentos) && count(x.faturaveis) && count(x.nao_faturaveis) && decimal(x.valor_faturavel), signal),
    rolls: (input: Period & { clientId: string }, signal?: AbortSignal) => query<BillingRoll>("/v1/industrial-billing/rolls", input, x => object(x) && uuid(x.ordem_id) && text(x.numero) && nullableText(x.data_retirada) && text(x.status) && nullableText(x.condicao_pagamento) && decimal(x.valor_total) && decimal(x.valor_pago) && nullableText(x.motivo_bloqueio), signal),
    invoices: (input: Period, signal?: AbortSignal) => query<BillingInvoice>("/v1/industrial-billing/invoices", input, x => object(x) && uuid(x.id) && text(x.razao_social) && text(x.periodo_inicio) && text(x.periodo_fim) && decimal(x.valor_total) && decimal(x.valor_pago) && text(x.status) && nullableText(x.status_pagamento) && nullableText(x.data_vencimento), signal),
  };
}
