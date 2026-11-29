import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { useAuth } from "@/contexts/AuthContext";
import { OrdemServico } from "./useOrdensServico";
import { getAllowedOrderOrigins } from "@/lib/workspaceScope";

interface OrderScope {
  stage?: "active" | "expedition" | "delivered";
  promisedDay?: string;
  deliveredWindow?: { start: string; end: string };
}

export const useFilteredOrdensServico = (enabled = true, scope?: OrderScope) => {
  const { activeArea } = useWorkspace();
  const { activeTenant, session } = useAuth();

  return useQuery({
    queryKey: ["ordens_servico", session?.user.id, activeTenant?.id, activeArea, scope],
    enabled: enabled && Boolean(session?.user.id && activeTenant?.id),
    queryFn: async ({ signal }) => {
      if (!session?.user.id || !activeTenant?.id) {
        throw new Error("Uma sessão autenticada e uma empresa ativa são obrigatórias para listar pedidos");
      }
      let query = supabase
        .from("ordens_servico")
        .select(`
          *,
          cliente:clientes!ordens_servico_cliente_id_fkey(razao_social, classificacao),
          motorista:motoristas!ordens_servico_motorista_id_fkey(nome),
          veiculo:veiculos!ordens_servico_veiculo_id_fkey(placa, modelo)
        `)
        .filter("tenant_id", "eq", activeTenant.id)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .abortSignal(signal);

      const allowedOrigins = getAllowedOrderOrigins(activeArea);
      if (allowedOrigins) query = query.in("origem", [...allowedOrigins]);
      if (scope?.stage === "active") query = query.not("status", "in", '("entregue","cancelada","cancelado")');
      if (scope?.stage === "expedition") query = query.eq("status", "expedicao");
      if (scope?.stage === "delivered") query = query.eq("status", "entregue");
      if (scope?.promisedDay) query = query.eq("data_previsao_entrega", scope.promisedDay);
      if (scope?.deliveredWindow) {
        query = query.gte("updated_at", scope.deliveredWindow.start).lt("updated_at", scope.deliveredWindow.end);
      }

      if (!scope) {
        const { data, error } = await query;
        if (error) throw error;
        return data as OrdemServico[];
      }

      const orders: OrdemServico[] = [];
      const pageSize = 400;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await query.range(offset, offset + pageSize - 1);
        if (error) throw error;
        orders.push(...(data as OrdemServico[]));
        if (data.length < pageSize) return orders;
      }
    },
  });
};
