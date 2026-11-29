import { useMemo } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { useAuth } from "@/contexts/AuthContext";
import { parseCanonicalOrderScan } from "@/lib/orderScanner";
import { CLIENT_ORDER_STATUS_LABELS } from "@/lib/clientProfile";

export interface ItemOS {
  id: string;
  produto_id: string;
  quantidade: number;
  quantidade_aprovada?: number;
  quantidade_retida?: number;
  quantidade_retrabalho?: number;
  quantidade_entregue?: number;
  preco_unitario: number;
  subtotal: number;
  cor_item: string | null;
  marca_item: string | null;
  avarias: string | null;
  observacoes: string | null;
  posicao_prateleira: string | null;
  produto?: {
    nome: string;
    codigo: string | null;
    unidade?: string | null;
  };
}

export interface ResumoFaturaRol {
  id: string;
  vencimento: string | null;
  status: "pago" | "parcial" | "pendente" | "cancelado";
  total: number;
  recebido: number;
}

export interface OrdemServicoConsulta {
  fatura?: ResumoFaturaRol | null;
  id: string;
  numero: string;
  status: string;
  status_logistica: string;
  entrega_modalidade: string;
  data_retirada: string;
  data_previsao_entrega: string | null;
  data_entrega: string | null;
  valor_total: number | null;
  valor_acrescimo_express?: number | null;
  taxa_entrega?: number | null;
  delivery_modelo_snapshot?: string | null;
  delivery_distancia_km_snapshot?: number | null;
  delivery_taxa_base_snapshot?: number | null;
  delivery_taxa_km_snapshot?: number | null;
  valor_desconto: number | null;
  valor_pago: number | null;
  status_pagamento: string | null;
  forma_pagamento: string | null;
  condicao_pagamento?: string | null;
  prioridade?: string | null;
  recebimento_modalidade?: string | null;
  percentual_urgencia?: number | null;
  urgente: boolean | null;
  observacoes: string | null;
  atendente_id?: string | null;
  atendente?: { id: string; nome: string } | null;
  cliente: {
    id: string;
    razao_social: string;
    nome_fantasia: string | null;
    telefone: string | null;
  };
  itens: ItemOS[];
  leitura?: {
    tipo: "pedido" | "item";
    itemId?: string;
  };
}

type OrderSummary = Omit<OrdemServicoConsulta, "itens"> & {
  created_at: string;
  quantidades: Record<string, number>;
};

type OrderCursor = { date: string; id: string };

export function useConsultaOS(
  searchTerm: string,
  statusFilter?: string,
  options: { enabled?: boolean; recent?: boolean; dateFrom?: string; dateTo?: string; attendantId?: string } = {},
) {
  const { activeArea } = useWorkspace();
  const { activeTenant, user } = useAuth();
  const term = searchTerm.trim();
  const hasFilter = Boolean(options.dateFrom || options.dateTo || options.attendantId || (statusFilter && statusFilter !== "todos"));
  const scan = parseCanonicalOrderScan(term);
  const query = useInfiniteQuery({
    queryKey: ["consulta-os", "lista", activeTenant?.id, user?.id, activeArea, term.toLocaleUpperCase("pt-BR"), statusFilter, options.dateFrom, options.dateTo, options.attendantId],
    enabled: options.enabled !== false && Boolean(activeTenant && user && activeArea !== "central" && (term.length >= 2 || hasFilter)),
    staleTime: 30_000,
    refetchInterval: activeArea === "industrial" && options.enabled !== false ? 30_000 : false,
    initialPageParam: null as OrderCursor | null,
    queryFn: async ({ pageParam, signal }) => {
      if (!activeTenant || !user || activeArea === "central") throw new Error("Operação indisponível");
      const number = /^(?:(?:OS|ROL)[-\s]*)?(\d[\d\s-]*)$/i.exec(term);
      const type = scan?.kind === "item" ? "item" : scan ? "etiqueta" : number ? "numero" : term.length >= 2 ? "cliente" : "filtros";
      const { data, error } = await supabase.rpc("buscar_resumos_rol_pdv", {
        _empresa: activeTenant.id, _area: activeArea, _tipo: type,
        _busca: scan?.kind === "order" ? scan.orderNumber : number?.[1].trim() ?? term,
        _item: scan?.kind === "item" ? scan.itemId : null,
        _etapa: statusFilter && statusFilter !== "todos" ? statusFilter : null,
        _de: options.dateFrom ?? null, _ate: options.dateTo ?? null, _atendente: options.attendantId ?? null,
        _antes: pageParam?.date ?? null, _antes_id: pageParam?.id ?? null,
      }).abortSignal(signal);
      if (error) throw error;
      const rows = (data ?? []) as unknown as OrderSummary[];
      const orders = rows.slice(0, 30).map(order => ({
        ...order,
        leitura: scan ? { tipo: scan.kind === "item" ? "item" as const : "pedido" as const, itemId: scan.kind === "item" ? scan.itemId : undefined } : undefined,
      }));
      const last = orders.at(-1);
      return { orders, next: rows.length > orders.length && last ? { date: last.created_at, id: last.id } : undefined };
    },
    getNextPageParam: page => page.next,
  });
  const orders = useMemo(() => query.data?.pages.flatMap(page => page.orders), [query.data]);
  return { ...query, data: orders };
}

export function useItensConsultaOS(orderId?: string) {
  const { activeTenant, user } = useAuth();
  const { activeArea } = useWorkspace();
  return useQuery({
    queryKey: ["consulta-os", "itens", activeTenant?.id, user?.id, activeArea, orderId],
    enabled: Boolean(orderId && activeTenant && user && activeArea !== "central"),
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      if (!activeTenant || !orderId) throw new Error("ROL indisponível");
      const items: ItemOS[] = [];
      const size = 500;
      for (let offset = 0; ; offset += size) {
        const { data, error } = await supabase.from("itens_ordem_servico")
          .select(`id, produto_id, quantidade, quantidade_aprovada, quantidade_retida, quantidade_retrabalho,
            quantidade_entregue, preco_unitario, subtotal, cor_item, marca_item, avarias, observacoes, posicao_prateleira,
            produto:produtos!itens_ordem_servico_produto_id_fkey(nome, codigo, unidade)`)
          .eq("ordem_servico_id", orderId).filter("tenant_id", "eq", activeTenant.id)
          .order("id").range(offset, offset + size - 1).abortSignal(signal);
        if (error) throw error;
        items.push(...data as unknown as ItemOS[]);
        if (data.length < size) return items;
      }
    },
  });
}

// Get status label and color
export function getStatusConfig(status: string) {
  const config: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
    "entrada": { label: "Entrada", variant: "secondary" },
    "triagem": { label: "Triagem", variant: "secondary" },
    "lavagem": { label: "Lavagem", variant: "default" },
    "secagem": { label: "Secagem", variant: "default" },
    "passadoria": { label: "Passadoria", variant: "default" },
    "dobragem": { label: "Dobragem", variant: "default" },
    "conferencia": { label: "Conferência", variant: "default" },
    "embalagem": { label: "Embalagem", variant: "default" },
    "pronto_entrega": { label: "Pronto Entrega", variant: "outline" },
    "entregue": { label: "Entregue", variant: "secondary" },
    "cancelado": { label: "Cancelado", variant: "destructive" },
  };
  return { label: CLIENT_ORDER_STATUS_LABELS[status] ?? config[status]?.label ?? status,
    variant: status === "cancelada" ? "destructive" as const : config[status]?.variant ?? "secondary" as const };
}
