export type SupplierScope = { tenantId: string; area: 'central' | 'industrial' };
export type SupplierRow = { id: string; nome: string; categoria: string | null; telefone: string | null; email: string | null; ativo: boolean };
export type SupplierPage = { items: SupplierRow[]; page: number; hasNext: boolean };
const object = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);
const uuid = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const optionalText = (x: unknown): x is string | null => x === null || typeof x === 'string';
export class SupplierError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null) { super(message); this.status = status; }
}

export function createCoreSupplierDirectoryClient(baseUrl: string, auth: { getAccessToken(): string | null }) {
  const url = new URL(baseUrl);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) throw new Error('Origem da API inválida.');
  return {
    async search(input: SupplierScope & { term: string; page: number }, signal?: AbortSignal): Promise<SupplierPage> {
      if (!uuid(input.tenantId) || !['central', 'industrial'].includes(input.area) || typeof input.term !== 'string' || input.term.length > 80 || input.term.includes('\0') || !Number.isSafeInteger(input.page) || input.page < 1 || input.page > 400) throw new SupplierError('Parâmetros inválidos.', 400);
      const token = auth.getAccessToken();
      if (!token) throw new SupplierError('Entre novamente.', 401);
      let response: Response;
      try { response = await fetch(`${url.origin}/v1/suppliers/search`, { method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(input) }); }
      catch (error) { if (signal?.aborted) throw error; throw new SupplierError('Não foi possível conectar à API.', null); }
      let result: unknown;
      try { result = await response.json(); } catch { throw new SupplierError('Resposta inválida.', response.status); }
      if (!response.ok) throw new SupplierError('Não foi possível consultar fornecedores.', response.status);
      if (!object(result) || !object(result.data) || !Array.isArray(result.data.items) || result.data.items.length > 25 || result.data.page !== input.page || typeof result.data.hasNext !== 'boolean' ||
          !result.data.items.every((item: unknown) => object(item) && uuid(item.id) && typeof item.nome === 'string' && optionalText(item.categoria) && optionalText(item.telefone) && optionalText(item.email) && typeof item.ativo === 'boolean')) throw new SupplierError('Resposta inválida.', null);
      return { items: result.data.items as SupplierRow[], page: input.page, hasNext: result.data.hasNext };
    },
  };
}
