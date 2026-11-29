import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { supabase } from "@/integrations/supabase/client";
import {
  correspondeSituacaoListaDia,
  criarLinhaListaDia,
  usaPeriodoDePrevisao,
  type ListaDiaFiltros,
  type ListaDiaRol,
  type ListaDiaRolOrigem,
} from "@/lib/listaDiaRols";
import { getAllowedOrderOrigins } from "@/lib/workspaceScope";
import { clientClassificationValuesForArea } from "@/lib/operations";
import { fetchReportPages } from "@/lib/reportPagination";

const LISTA_DIA_PAGE_SIZE = 1000;
const LISTA_DIA_MAX_ROWS = 10000;

export interface ListaDiaConsulta {
  rols: ListaDiaRol[];
  totalEncontrado: number;
  resultadoLimitado: boolean;
  exigeCliente: boolean;
}

function normalizarNumeroRol(valor: string): string {
  return valor.replace(/[^a-zA-Z0-9-]/g, "").trim();
}

/**
 * Consulta consolidada da Lista do Dia. O escopo de empresa e operação é
 * aplicado antes dos filtros visuais; as políticas RLS continuam sendo a
 * proteção definitiva no banco.
 */
export function useListaDiaRols(filtros: ListaDiaFiltros, enabled = true) {
  const { activeTenant, session } = useAuth();
  const { activeArea } = useWorkspace();
  const allowedOrigins = getAllowedOrderOrigins(activeArea);
  const exigeCliente = filtros.tipoRelatorio === "extrato" && !filtros.clienteId;

  return useQuery({
    queryKey: [
      "lista-dia-rols",
      session?.user.id,
      activeTenant?.id,
      activeArea,
      filtros.tipoRelatorio,
      filtros.dataEntradaInicio,
      filtros.dataEntradaFim,
      filtros.previsaoInicio,
      filtros.previsaoFim,
      filtros.situacao,
      filtros.numeroRol,
      filtros.clienteId,
      filtros.etapa,
      filtros.pagamento,
      filtros.buscaCliente,
      filtros.entregaInicio,
      filtros.entregaFim,
      filtros.deliverySituacao,
    ],
    enabled: enabled && Boolean(session?.user.id && activeTenant?.id),
    queryFn: async (): Promise<ListaDiaConsulta> => {
      if (!session?.user.id || !activeTenant?.id) {
        throw new Error("Uma sessão autenticada e uma empresa ativa são obrigatórias para consultar a lista do dia");
      }
      if (exigeCliente) {
        return { rols: [], totalEncontrado: 0, resultadoLimitado: false, exigeCliente: true };
      }

      let query = supabase
        .from("ordens_servico")
        .select(`
          id,
          numero,
          status,
          status_logistica,
          status_pagamento,
          data_retirada,
          data_previsao_entrega,
          data_entrega,
          entrega_modalidade,
          endereco_atendimento_snapshot,
          valor_total,
          valor_pago,
          atendente_id,
          cliente:clientes!ordens_servico_cliente_id_fkey!inner(
            id,
            razao_social,
            nome_fantasia,
            telefone,
            classificacao,
            tenant_id
          ),
          itens:itens_ordem_servico!itens_ordem_servico_ordem_servico_id_fkey(
            quantidade,
            quantidade_entregue,
            produto:produtos!itens_ordem_servico_produto_id_fkey(unidade)
          )
        `, { count: "exact" })
        .filter("tenant_id", "eq", activeTenant.id)
        .filter("cliente.tenant_id", "eq", activeTenant.id);

      if (filtros.etapa !== "cancelada") query = query.not("status", "in", '("cancelada","cancelado")');
      if (filtros.etapa && filtros.etapa !== "todos") {
        query = filtros.etapa === "cancelada" ? query.in("status", ["cancelada", "cancelado"]) : query.eq("status", filtros.etapa);
      }
      if (filtros.pagamento && filtros.pagamento !== "todos") query = query.eq("status_pagamento", filtros.pagamento);

      if (allowedOrigins) query = query.in("origem", [...allowedOrigins]);
      if (activeArea !== "central") query = query.in("cliente.classificacao", clientClassificationValuesForArea(activeArea));

      if (filtros.clienteId) query = query.eq("cliente_id", filtros.clienteId);

      const numeroRol = normalizarNumeroRol(filtros.numeroRol);
      if (numeroRol) query = query.ilike("numero", `%${numeroRol}%`);

      if (filtros.tipoRelatorio === "entrega") {
        query = query.in("status_logistica", ["aguardando_entrega", "entrega_parcial", "tentativa_falha", "em_rota"]);
      }
      if (filtros.tipoRelatorio === "passadoria") query = query.eq("status", "passadoria");
      if (filtros.tipoRelatorio === "coleta") query = query.eq("status_logistica", "aguardando_coleta");
      if (filtros.tipoRelatorio === "abertos") query = query.not("status", "in", '("entregue","cancelada","cancelado")');
      if (filtros.tipoRelatorio === "producao") query = query.not("status", "in", '("expedicao","entregue","cancelada","cancelado")');
      if (filtros.tipoRelatorio === "prontos") query = query.eq("status", "expedicao");
      if (["delivery_previsto", "delivery_realizado"].includes(filtros.tipoRelatorio)) query = query.eq("entrega_modalidade", "entrega");
      if (filtros.tipoRelatorio === "delivery_realizado") query = query.not("data_entrega", "is", null);

      // Os dois intervalos são independentes, como no relatório de referência:
      // o usuário pode consultar por entrada, por previsão ou combinar ambos.
      if (filtros.dataEntradaInicio) query = query.gte("data_retirada", filtros.dataEntradaInicio);
      if (filtros.dataEntradaFim) query = query.lte("data_retirada", filtros.dataEntradaFim);
      if (filtros.previsaoInicio) query = query.gte("data_previsao_entrega", filtros.previsaoInicio);
      if (filtros.previsaoFim) query = query.lte("data_previsao_entrega", filtros.previsaoFim);
      if (filtros.entregaInicio) query = query.gte("data_entrega", filtros.entregaInicio);
      if (filtros.entregaFim) query = query.lte("data_entrega", filtros.entregaFim);

      query = usaPeriodoDePrevisao(filtros.tipoRelatorio)
        ? query.order("data_previsao_entrega", { ascending: true })
        : query.order("data_retirada", { ascending: true });

      query = query.order("numero", { ascending: true }).order("id", { ascending: true });
      const result = await fetchReportPages<ListaDiaRolOrigem>(async (from, to) => {
        const { data, error, count } = await query.range(from, to);
        if (error) throw error;
        return { rows: (data ?? []) as unknown as ListaDiaRolOrigem[], count };
      }, LISTA_DIA_PAGE_SIZE, LISTA_DIA_MAX_ROWS);
      const rows = result.rows;

      const busca = filtros.buscaCliente?.trim().toLocaleLowerCase("pt-BR") ?? "";
      const attendantNames = new Map<string, string>();
      const attendantIds = [...new Set(rows.map((row) => row.atendente_id).filter((id): id is string => Boolean(id)))];
      const employeeTable = supabase.from("funcionarios") as unknown as {
        select: (fields: string) => { eq: (column: string, value: string) => {
          in: (column: string, values: string[]) => Promise<{ data: Array<{ id: string; nome: string }> | null; error: Error | null }>;
        } };
      };
      for (let offset = 0; offset < attendantIds.length; offset += 100) {
        const { data: attendants, error } = await employeeTable.select("id,nome")
          .eq("tenant_id", activeTenant.id).in("id", attendantIds.slice(offset, offset + 100));
        if (error) throw error;
        attendants?.forEach((attendant) => attendantNames.set(attendant.id, attendant.nome));
      }
      const rols = rows
        .filter((row) => !busca || [row.numero, row.cliente?.razao_social, row.cliente?.nome_fantasia, row.cliente?.telefone].some((campo) => campo?.toLocaleLowerCase("pt-BR").includes(busca)))
        .filter((row) => {
          if (!filtros.deliverySituacao || filtros.deliverySituacao === "todos") return true;
          const entregue = row.status === "entregue" || row.status_logistica === "entregue" || Boolean(row.data_entrega);
          return filtros.deliverySituacao === "entregue" ? entregue : !entregue;
        })
        .map((row) => criarLinhaListaDia({ ...row, atendente_nome: row.atendente_id ? attendantNames.get(row.atendente_id) ?? null : null }))
        .filter((rol) => correspondeSituacaoListaDia(rol, filtros.situacao));

      return {
        rols,
        totalEncontrado: result.total,
        resultadoLimitado: result.limited,
        exigeCliente: false,
      };
    },
  });
}
