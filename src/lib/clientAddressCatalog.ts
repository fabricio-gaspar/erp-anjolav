import { supabase } from "@/integrations/supabase/client";
import type { EnderecoCliente } from "@/hooks/useClientes";

export async function fetchClientAddresses(tenantId: string, clientIds: string[], activeOnly = false) {
  const batchSize = 50;
  const concurrency = 4;
  const pageSize = 500;
  async function readBatch(ids: string[]) {
    const result: EnderecoCliente[] = [];
    for (let offset = 0; ; offset += pageSize) {
      let query = supabase.from("enderecos_clientes").select("*")
        .filter("tenant_id", "eq", tenantId).in("cliente_id", ids)
        .order("ativo", { ascending: false }).order("principal", { ascending: false })
        .order("updated_at", { ascending: false }).order("id")
        .range(offset, offset + pageSize - 1);
      if (activeOnly) query = query.eq("ativo", true);
      const { data, error } = await query;
      if (error) throw error;
      result.push(...data as EnderecoCliente[]);
      if (data.length < pageSize) return result;
    }
  }

  const result: EnderecoCliente[] = [];
  for (let start = 0; start < clientIds.length; start += batchSize * concurrency) {
    const pending = [];
    for (let i = start; i < Math.min(start + batchSize * concurrency, clientIds.length); i += batchSize) {
      pending.push(readBatch(clientIds.slice(i, i + batchSize)));
    }
    const pages = await Promise.all(pending);
    result.push(...pages.flat());
  }
  return result;
}
