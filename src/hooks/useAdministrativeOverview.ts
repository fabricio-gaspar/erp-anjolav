import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import type { WorkspaceArea } from "@/lib/appRoutes";
import type { DueSummary } from "@/lib/overviewSummary";

export interface AdministrativeOverview {
  hoje: string;
  ordens: {
    abertos_hoje: number;
    atrasados: number;
    prontos_retirada: number;
    prontos_entrega: number;
    delivery_hoje: number;
    delivery_proximo: number;
  } | null;
  pecas_em_producao: number | null;
  agenda_atrasada: { coletas: number; entregas: number; inicio: string | null } | null;
  faturado_mes: number | null;
  recebido_hoje: number | null;
  contas_pagar: (DueSummary & { saldo: number }) | null;
}

export function useAdministrativeOverview(area: WorkspaceArea, enabled: boolean) {
  const { activeTenant, user } = useAuth();
  return useQuery({
    queryKey: ["overview-summary", activeTenant?.id, user?.id, area],
    enabled: enabled && Boolean(activeTenant?.id && user?.id),
    staleTime: 0,
    retry: false,
    refetchInterval: 60_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("consultar_resumo_visao_geral", { _area: area }).abortSignal(signal);
      if (error) throw error;
      const summary = data as unknown as AdministrativeOverview | null;
      if (!summary || !/^\d{4}-\d{2}-\d{2}$/.test(summary.hoje)) {
        throw new Error("Resposta incompleta da Visão Geral.");
      }
      return summary;
    },
  });
}
