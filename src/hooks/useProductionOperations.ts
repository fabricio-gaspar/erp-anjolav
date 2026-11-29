import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { createIdempotencyKey } from "@/lib/idempotency";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkspace } from "@/contexts/WorkspaceContext";

import { getAllowedOrderOrigins } from "@/lib/workspaceScope";

export interface ProductionOrderCommand {
  id: string;
  dadosFormulario?: Record<string, unknown>;
  itens?: Array<{ produto_id: string; quantidade: number }>;
}

async function invalidateProduction(queryClient: ReturnType<typeof useQueryClient>) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["ordens_servico"] }),
    queryClient.invalidateQueries({ queryKey: ["historico_producao"] }),
    queryClient.invalidateQueries({ queryKey: ["itens_ordem_servico"] }),
    queryClient.invalidateQueries({ queryKey: ["production-operations"] }),
    queryClient.invalidateQueries({ queryKey: ["production-batches"] }),
  ]);
}

export function useProductionOperations() {
  const queryClient = useQueryClient();
  const { activeTenant, session } = useAuth();
  const { activeArea } = useWorkspace();

  const operations = useQuery({
    queryKey: ["production-operations", session?.user.id, activeTenant?.id, activeArea],
    enabled: Boolean(session?.user.id && activeTenant?.id),
    queryFn: async () => {
      if (!session?.user.id || !activeTenant?.id) {
        throw new Error("Uma sessão autenticada e uma empresa ativa são obrigatórias para listar operações de produção");
      }
      let query = supabase.from("historico_producao").select(`
        id, etapa_anterior, etapa_nova, observacoes, created_at, dados_formulario,
        funcionario:funcionarios!historico_producao_funcionario_id_fkey(nome),
        ordem:ordens_servico!historico_producao_ordem_servico_id_fkey!inner(numero, origem, tenant_id)
      `).eq("tenant_id", activeTenant.id).eq("ordem.tenant_id", activeTenant.id)
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(6);
      const origins = getAllowedOrderOrigins(activeArea);
      if (origins) query = query.in("ordem.origem", [...origins]);
      const { data, error } = await query;
      if (error) throw error;
      return data.map(row => {
        const meta = row.dados_formulario;
        return {
          ...row,
          ocorrencia: !!meta && typeof meta === "object" && !Array.isArray(meta) && meta.tipo === "ocorrencia",
        };
      });
    },
  });

  const processQueue = useMutation({
    mutationFn: async (input: {
      orders: ProductionOrderCommand[];
      expectedStage: string;
      nextStage: string;
      employeeId?: string;
      resource?: string;
      occurrence?: string;
      newForecast?: string;
      idempotencyKey?: string;
    }) => {
      if (!session?.user.id || !activeTenant?.id) {
        throw new Error("Uma sessão autenticada e uma empresa ativa são obrigatórias para processar a produção");
      }
      const { data, error } = await supabase.rpc("processar_fila_producao", {
        _ordens: input.orders.map((order) => ({
          id: order.id,
          dados_formulario: order.dadosFormulario ?? {},
          itens: order.itens ?? [],
        })) as unknown as Json,
        _etapa_esperada: input.expectedStage,
        _proxima_etapa: input.nextStage,
        _funcionario_id: input.employeeId || null,
        _recurso: input.resource?.trim() || null,
        _ocorrencia: input.occurrence?.trim() || null,
        _nova_previsao: input.newForecast || null,
        _idempotency_key: input.idempotencyKey ?? createIdempotencyKey("production"),
      });
      if (error) throw error;
      return data as {
        orderCount: number;
        batchId: string | null;
        batchNumber: string | null;
        idempotent: boolean;
      };
    },
    onSuccess: async (result) => {
      await invalidateProduction(queryClient);
      toast.success(
        result.batchNumber
          ? `${result.orderCount} ROLs processados no lote ${result.batchNumber}.`
          : "Etapa de produção registrada.",
      );
    },
    onError: (error: Error) => toast.error(`Produção não atualizada: ${error.message}`),
  });

  const registerOccurrence = useMutation({
    mutationFn: async (input: {
      orderIds: string[];
      expectedStage: string;
      employeeId?: string;
      occurrence: string;
      newForecast?: string;
      idempotencyKey?: string;
    }) => {
      if (!session?.user.id || !activeTenant?.id) {
        throw new Error("Uma sessão autenticada e uma empresa ativa são obrigatórias para registrar ocorrências");
      }
      const { data, error } = await supabase.rpc("registrar_ocorrencia_producao", {
        _ordem_ids: input.orderIds,
        _etapa_esperada: input.expectedStage,
        _funcionario_id: input.employeeId || null,
        _ocorrencia: input.occurrence.trim(),
        _nova_previsao: input.newForecast || null,
        _idempotency_key: input.idempotencyKey ?? createIdempotencyKey("production-incident"),
      });
      if (error) throw error;
      return data;
    },
    onSuccess: async () => {
      await invalidateProduction(queryClient);
      toast.success("Ocorrência registrada na fila de produção.");
    },
    onError: (error: Error) => toast.error(`Ocorrência não registrada: ${error.message}`),
  });

  return { operations, processQueue, registerOccurrence };
}
