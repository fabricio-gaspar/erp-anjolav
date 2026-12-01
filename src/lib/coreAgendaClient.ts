import type { Agendamento } from "@/hooks/useAgendamentos";

type Area = "residencial" | "industrial";
type Input = { tenantId: string; area: Area; start: string; end: string; pendingOnly: boolean; type: "retirada" | "entrega" | null; page: number };
export type AgendaChange = { tenantId: string; area: Area; id: string; revision: string } & (
  | { action: "reschedule"; data: { date: string; time: string | null } }
  | { action: "observe"; data: { notes: string } }
  | { action: "cancel"; data: { reason: string } }
);
type Page = { items: Agendamento[]; page: number; hasMore: boolean };
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const uuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const nullable = (value: unknown): value is string | null => value === null || typeof value === "string";
export class CoreAgendaError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null) { super(message); this.status = status; }
}

export function createCoreAgendaClient(baseUrl: string, auth: { getAccessToken(): string | null }) {
  return {
    async change(input: AgendaChange): Promise<void> {
      const token = auth.getAccessToken();
      if (!token) throw new CoreAgendaError("Entre novamente para alterar a agenda.", 401);
      let response: Response;
      try {
        response = await fetch(`${baseUrl}/v1/agenda/appointments/change`, { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(input) });
      } catch { throw new CoreAgendaError("Não foi possível confirmar a alteração. Atualize a agenda antes de tentar novamente.", null); }
      if (!response.ok) throw new CoreAgendaError(response.status === 409 ? "Agendamento indisponível ou alterado. Atualize a agenda." : "Não foi possível alterar a agenda para esta empresa e área.", response.status);
      let body: unknown;
      try { body = await response.json(); } catch { throw new CoreAgendaError("Resposta inválida. Atualize a agenda.", null); }
      if (!object(body) || !object(body.data) || body.data.id !== input.id) throw new CoreAgendaError("Resposta inválida. Atualize a agenda.", null);
    },
    async appointments(input: Input, signal?: AbortSignal): Promise<Page> {
      const token = auth.getAccessToken();
      if (!token) throw new CoreAgendaError("Entre novamente para consultar a agenda.", 401);
      let response: Response;
      try {
        response = await fetch(`${baseUrl}/v1/agenda/appointments/list`, { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", signal,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(input) });
      } catch (error) { if (signal?.aborted) throw error; throw new CoreAgendaError("Não foi possível consultar a agenda.", null); }
      if (!response.ok) throw new CoreAgendaError("Não foi possível consultar a agenda para esta empresa e área.", response.status);
      let body: unknown;
      try { body = await response.json(); } catch { throw new CoreAgendaError("Resposta inválida da agenda.", null); }
      if (!object(body) || !object(body.data) || !Array.isArray(body.data.items) || body.data.items.length > 50 || body.data.page !== input.page || typeof body.data.hasMore !== "boolean") throw new CoreAgendaError("Resposta inválida da agenda.", null);
      const items = body.data.items.map((row: unknown): Agendamento => {
        if (!object(row) || !uuid(row.id) || !uuid(row.cliente_id) || !["retirada", "entrega"].includes(String(row.tipo)) || typeof row.data !== "string" || !nullable(row.horario) || !nullable(row.frequencia) || !(row.recorrente === null || typeof row.recorrente === "boolean") || !(row.motorista_id === null || uuid(row.motorista_id)) || !nullable(row.observacoes) || !(row.status === null || typeof row.status === "string") || typeof row.created_at !== "string" || typeof row.updated_at !== "string" || typeof row.razao_social !== "string" || !nullable(row.motorista_nome) || typeof row.gerado_por_configuracao_cliente !== "boolean") throw new CoreAgendaError("Resposta inválida da agenda.", null);
        return { id: row.id, cliente_id: row.cliente_id, tipo: row.tipo as Agendamento["tipo"], data: row.data, horario: row.horario, frequencia: row.frequencia, recorrente: row.recorrente === true, motorista_id: row.motorista_id as string | null, observacoes: row.observacoes, status: row.status as Agendamento["status"], created_at: row.created_at, updated_at: row.updated_at, isConfiguredSchedule: row.gerado_por_configuracao_cliente, cliente: { razao_social: row.razao_social }, motorista: row.motorista_nome === null ? undefined : { nome: row.motorista_nome } };
      });
      return { items, page: input.page, hasMore: body.data.hasMore };
    },
  };
}
