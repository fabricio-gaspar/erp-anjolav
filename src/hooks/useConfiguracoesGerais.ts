import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";

export interface ConfiguracaoGeral {
  id: string;
  nome_empresa: string | null;
  cor_primaria: string | null;
  pdv_template_theme: string;
  logo_url: string | null;
  pix_tipo_chave: string | null;
  pix_chave: string | null;
  banco_nome: string | null;
  banco_agencia: string | null;
  banco_conta: string | null;
  banco_titular: string | null;
  template_pix: string | null;
  template_boleto: string | null;
  template_transferencia: string | null;
  whatsapp_numero: string | null;
  caixa_horario_fechamento: string | null;
  faturamento_limite_rols: number;
  faturamento_relatorios_ativo: boolean;
  faturamento_nfse_ativo: boolean;
  faturamento_boleto_ativo: boolean;
  faturamento_email_ativo: boolean;
  faturamento_whatsapp_ativo: boolean;
  // Campos de endereço da empresa
  endereco_logradouro: string | null;
  endereco_numero: string | null;
  endereco_complemento: string | null;
  endereco_bairro: string | null;
  endereco_cidade: string | null;
  endereco_uf: string | null;
  endereco_cep: string | null;
  endereco_latitude: number | null;
  endereco_longitude: number | null;
  created_at: string;
  updated_at: string;
}

export type ConfiguracaoGeralUpdate = Partial<Omit<ConfiguracaoGeral, "id" | "created_at" | "updated_at">>;

export function useConfiguracoesGerais(enabled = true) {
  const queryClient = useQueryClient();
  const { activeTenant } = useAuth();
  const tenantId = activeTenant?.id ?? null;

  const { data: configuracao, isLoading, error } = useQuery({
    queryKey: ["configuracoes_gerais", tenantId],
    enabled: enabled && Boolean(tenantId),
    queryFn: async () => {
      if (!tenantId) return null;
      const { data, error } = await supabase
        .from("configuracoes_gerais")
        .select("*")
        .filter("tenant_id", "eq", tenantId)
        .maybeSingle();
      if (error) throw error;
      return data as ConfiguracaoGeral | null;
    },
  });

  const saveConfiguracao = useMutation({
    mutationFn: async (updates: ConfiguracaoGeralUpdate) => {
      if (!tenantId) throw new Error("Empresa ativa não encontrada.");
      const { data: existing, error: lookupError } = await supabase
        .from("configuracoes_gerais")
        .select("id")
        .filter("tenant_id", "eq", tenantId)
        .maybeSingle();
      if (lookupError) throw lookupError;

      if (existing) {
        const { data, error } = await supabase
          .from("configuracoes_gerais")
          .update(updates)
          .eq("id", existing.id)
          .filter("tenant_id", "eq", tenantId)
          .select()
          .single();
        if (error) throw error;
        return data;
      } else {
        const { data, error } = await supabase
          .from("configuracoes_gerais")
          .insert({ ...updates, tenant_id: tenantId })
          .select()
          .single();
        if (error) throw error;
        return data;
      }
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(["configuracoes_gerais", saved.tenant_id], saved);
      queryClient.invalidateQueries({ queryKey: ["configuracoes_gerais"] });
      toast.success("Configurações salvas com sucesso!");
    },
    onError: (error) => {
      toast.error("Erro ao salvar configurações: " + error.message);
    },
  });

  return {
    configuracao,
    isLoading,
    error,
    saveConfiguracao,
  };
}
