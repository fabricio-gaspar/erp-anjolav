import { supabase } from "@/integrations/supabase/client";
import type { Cliente } from "@/hooks/useClientes";
import type { WorkspaceArea } from "@/lib/appRoutes";
import { clientClassificationValuesForArea } from "@/lib/operations";

const PAGE_SIZE = 500;

export function clientCatalogQuery(userId: string | undefined, tenantId: string | undefined, area: WorkspaceArea) {
  return {
    queryKey: ["clientes", userId, tenantId, area],
    staleTime: 30_000,
    queryFn: async () => {
      if (!userId || !tenantId) throw new Error("Sessão e empresa são obrigatórias para listar clientes");
      const clients = new Map<string, Cliente>();
      let cursor: Pick<Cliente, "razao_social" | "id"> | undefined;
      for (let page = 0; page < 200; page++) {
        let query = supabase.from("clientes").select("*").filter("tenant_id", "eq", tenantId)
          .order("razao_social").order("id").limit(PAGE_SIZE);
        if (area !== "central") {
          const classifications = clientClassificationValuesForArea(area);
          query = classifications.length === 1
            ? query.eq("classificacao", classifications[0])
            : query.in("classificacao", classifications);
        }
        if (cursor) {
          // PostgREST exige aspas e escape nos valores da expressão lógica.
          const name = '"' + cursor.razao_social.replace(/["\\]/g, "\\$&") + '"';
          query = query.gte("razao_social", cursor.razao_social)
            .or(`razao_social.gt.${name},and(razao_social.eq.${name},id.gt.${cursor.id})`);
        }
        const { data, error } = await query;
        if (error) throw error;
        for (const client of data as Cliente[]) clients.set(client.id, client);
        if (data.length < PAGE_SIZE) return Array.from(clients.values());
        cursor = data[data.length - 1];
      }
      throw new Error("A lista de clientes excedeu o limite de consulta. Refine a busca.");
    },
  };
}
