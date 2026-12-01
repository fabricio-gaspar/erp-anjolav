import type { createCoreAuthClient } from "./coreAuthClient";

export type CoreEmployee = {
  id: string; user_id: string | null; nome: string; cargo: string; departamento: string | null;
  ativo: boolean; data_admissao: string | null; carga_horaria: number | string | null; dias_trabalhados: string[] | null;
};
export type CoreEmployeePatch = Partial<Pick<CoreEmployee, "departamento" | "data_admissao" | "dias_trabalhados"> & { carga_horaria: number | null }>;
export class CoreEmployeeError extends Error {
  constructor(message: string, readonly status: number | null) { super(message); }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const nullableText = (x: unknown) => x === null || typeof x === "string";
const invalid = () => new CoreEmployeeError("Resposta inválida da gestão de funcionários.", null);
function employee(value: unknown): CoreEmployee {
  if (!object(value) || typeof value.id !== "string" || !UUID.test(value.id) || !nullableText(value.user_id) ||
      (typeof value.user_id === "string" && !UUID.test(value.user_id)) || typeof value.nome !== "string" || typeof value.cargo !== "string" ||
      !nullableText(value.departamento) || typeof value.ativo !== "boolean" || !nullableText(value.data_admissao) ||
      !(value.carga_horaria === null || (typeof value.carga_horaria === "number" && Number.isFinite(value.carga_horaria)) ||
        (typeof value.carga_horaria === "string" && value.carga_horaria.trim() !== "" && Number.isFinite(Number(value.carga_horaria)))) ||
      !(value.dias_trabalhados === null || (Array.isArray(value.dias_trabalhados) && value.dias_trabalhados.every(day => typeof day === "string")))) throw invalid();
  return value as CoreEmployee;
}
export function createCoreEmployeeClient(baseUrl: string, auth: Pick<ReturnType<typeof createCoreAuthClient>, "getAccessToken">) {
  const url = new URL(baseUrl);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash || !(url.protocol === "https:" || (local && url.protocol === "http:"))) throw new Error("Origem inválida para a API.");
  async function call(body: object, mutation = false): Promise<Record<string, unknown>> {
    const unconfirmed = (status: number | null = null) => new CoreEmployeeError("Não foi possível confirmar a atualização; consulte o funcionário antes de repetir.", status);
    const token = auth.getAccessToken();
    if (!token) throw new CoreEmployeeError("Entre novamente para continuar.", 401);
    let response: Response;
    try {
      response = await fetch(`${url.origin}/v1/employees/manage`, { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    } catch { throw mutation ? unconfirmed() : new CoreEmployeeError("Não foi possível consultar funcionários.", null); }
    let payload: unknown;
    try { payload = await response.json(); } catch { throw mutation ? unconfirmed(response.status) : invalid(); }
    if (!response.ok) {
      if (mutation && (response.status >= 500 || [408, 425, 429].includes(response.status))) throw unconfirmed(response.status);
      const detail = object(payload) && object(payload.error) ? payload.error : null;
      throw new CoreEmployeeError(typeof detail?.message === "string" && detail.message.length <= 500 ? detail.message : "Operação indisponível.", response.status);
    }
    if (!object(payload) || !object(payload.data)) throw mutation ? unconfirmed(response.status) : invalid();
    return payload.data;
  }
  return {
    async search(tenantId: string, term: string) {
      const data = await call({ tenantId, action: "search", term });
      if (data.partial !== true || !Array.isArray(data.items) || data.items.length > 30 || typeof data.hasMore !== "boolean") throw invalid();
      return { items: data.items.map(employee), hasMore: data.hasMore };
    },
    async update(tenantId: string, employeeId: string, patch: CoreEmployeePatch, expected: CoreEmployeePatch) {
      const data = await call({ tenantId, action: "update", employeeId, ...patch, expected }, true);
      try { if (data.partial !== true) throw invalid(); return employee(data.employee); }
      catch { throw new CoreEmployeeError("Resposta inválida; consulte o funcionário antes de repetir.", null); }
    },
  };
}
