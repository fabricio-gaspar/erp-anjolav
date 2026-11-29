import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { readClosingTime } from "@/lib/overviewAlerts";

export interface BillingClosing {
  cliente_id: string;
  razao_social: string;
  inicio: string;
  fim: string;
  data_fechamento: string;
  quantidade: number;
  valor: number;
}

interface BillingAlerts {
  hoje: string;
  items: BillingClosing[];
}

export interface StockAlertItem {
  id: string;
  nome: string;
  unidade: string | null;
  saldo: number;
  minimo: number | null;
  repor: number;
}

export interface StockAlertGroup {
  total: number;
  items: StockAlertItem[];
}

interface StockAlerts {
  zerados: StockAlertGroup;
  baixos: StockAlertGroup;
}

export function useIndustrialClosingAlerts(enabled: boolean) {
  const { activeTenant, user } = useAuth();
  return useQuery({
    queryKey: ["billing-period-clients", "overview-closings", activeTenant?.id, user?.id],
    enabled: enabled && Boolean(activeTenant?.id && user?.id),
    staleTime: 15_000,
    refetchInterval: 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("consultar_avisos_fechamento_industrial").abortSignal(signal);
      if (error) throw error;
      const result = data as unknown as BillingAlerts | null;
      if (!result || typeof result.hoje !== "string" || !Array.isArray(result.items)) {
        throw new Error("Resposta incompleta dos fechamentos industriais");
      }
      return result;
    },
  });
}

export function useOverviewStockAlerts(enabled: boolean) {
  const { activeTenant, user } = useAuth();
  return useQuery({
    queryKey: ["stock-directory", "overview-alerts", activeTenant?.id, user?.id],
    enabled: enabled && Boolean(activeTenant?.id && user?.id),
    staleTime: 15_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("consultar_avisos_insumos_visao_geral").abortSignal(signal);
      if (error) throw error;
      const result = data as unknown as StockAlerts | null;
      if (!result || !Array.isArray(result.zerados?.items) || !Array.isArray(result.baixos?.items)) {
        throw new Error("Resposta incompleta dos avisos de estoque");
      }
      return result;
    },
  });
}

export function useCashClosingSchedule(enabled: boolean) {
  const { activeTenant, user } = useAuth();
  return useQuery({
    queryKey: ["configuracoes_gerais", activeTenant?.id, "cash-closing", user?.id],
    enabled: enabled && Boolean(activeTenant?.id && user?.id),
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from("configuracoes_gerais")
        .select("caixa_horario_fechamento")
        .filter("tenant_id", "eq", activeTenant!.id)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      return readClosingTime(data?.caixa_horario_fechamento);
    },
  });
}
