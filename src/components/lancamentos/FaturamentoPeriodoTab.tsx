import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { ChevronLeft, ChevronRight, FileCheck2, FileDown, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { escapeHtml, openPrintDocument, printDocumentWhenReady } from "@/lib/safePrint";
import { billingReportCells, billingReportLabel, billingReportTable, billingReportTableHtml } from "@/lib/billingReport";
import { csvSafeCell } from "@/lib/faturamentoUtils";
import { clientClassificationLabel } from "@/lib/operations";
import { useConfiguracoesGerais } from "@/hooks/useConfiguracoesGerais";
import { useConfiguracaoPagamentoCliente } from "@/hooks/useClientes";
import { parseCustomerPaymentTerms, BILLING_FREQUENCY_LABELS, PAYMENT_CONDITION_LABELS, PAYMENT_METHOD_LABELS, industrialClosingDescription } from "@/lib/customerPaymentTerms";
import { getBusinessMinute } from "@/lib/overviewAlerts";
import { suggestBillingPeriod } from "@/lib/billingCycles";

interface BillingClient {
  cliente_id: string;
  razao_social: string;
  cpf_cnpj: string | null;
  classificacao: string;
  tipo_relatorio: string;
  forma_pagamento: string | null;
  movimentos: number;
  faturaveis: number;
  nao_faturaveis: number;
  valor_faturavel: number;
}

interface BillingRol {
  ordem_id: string;
  numero: string;
  operacao: "industrial" | "residencial";
  data_retirada: string;
  status: string;
  condicao_pagamento: string | null;
  valor_total: number;
  valor_pago: number;
  lancamento_id: string | null;
  fatura_id: string | null;
  motivo_bloqueio: string | null;
}

interface BillingItem {
  id: string;
  produto_nome: string;
  quantidade: number;
  unidade: string;
  preco_unitario: number;
  subtotal: number;
}

type BillingClientDetails = Pick<BillingClient, "cliente_id" | "razao_social" | "cpf_cnpj" | "tipo_relatorio">;

interface ReportDraft {
  client: BillingClientDetails;
  rolls: BillingRol[];
  itemsByLaunch: Record<string, BillingItem[]>;
  total: number;
}

interface Paged<T> {
  total: number;
  items: T[];
}

const PAGE_SIZE = 25;
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dateLabel = (value: string) => format(parseISO(value), "dd/MM/yyyy");

function draftTable(draft: ReportDraft) {
  const items = draft.rolls.flatMap(roll =>
    (draft.itemsByLaunch[roll.lancamento_id || ""] || []).map(item => ({
      numero_rol: roll.numero, data_rol: roll.data_retirada, produto: item.produto_nome,
      quantidade: item.quantidade, unidade: item.unidade, valor_unitario: item.preco_unitario, valor_total: item.subtotal,
    }))
  );
  return billingReportTable(draft.client.tipo_relatorio, items);
}

function readPage<T>(value: unknown): Paged<T> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Resposta de consulta inválida.");
  const payload = value as { total?: unknown; items?: unknown };
  if (!Array.isArray(payload.items) || !Number.isFinite(Number(payload.total))) throw new Error("Resposta de consulta incompleta.");
  return { total: Number(payload.total), items: payload.items as T[] };
}

function downloadCsv(draft: ReportDraft, start: string, end: string) {
  const table = draftTable(draft);
  const csv = [table.headers, ...table.rows.map(row => billingReportCells(table, row, true))]
    .map(row => row.map(csvSafeCell).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `faturamento-${draft.client.cliente_id.slice(0, 8)}-${start}-${end}.csv`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function printReport(draft: ReportDraft, start: string, end: string) {
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório de faturamento</title>
  <style>body{font:13px Arial,sans-serif;margin:28px;color:#102033}h1{font-size:21px}p{margin:6px 0}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{border:1px solid #bac6d2;padding:7px;text-align:left}th{background:#edf4fb}.total{text-align:right;font-size:18px;font-weight:bold;margin-top:20px}</style>
  </head><body><h1>Relatório de faturamento</h1><p><strong>Cliente:</strong> ${escapeHtml(draft.client.razao_social)}</p>
  <p><strong>Documento:</strong> ${escapeHtml(draft.client.cpf_cnpj || "Não informado")}</p>
  <p><strong>ROLs abertos entre:</strong> ${dateLabel(start)} e ${dateLabel(end)}</p>
  <p><strong>Operação:</strong> ${draft.rolls[0]?.operacao === "industrial" ? "Industrial" : "Doméstico"}</p>
  <p><strong>Formato cadastrado:</strong> ${escapeHtml(billingReportLabel(draft.client.tipo_relatorio))}</p>
  ${billingReportTableHtml(draftTable(draft))}
  <p class="total">Total: ${money.format(draft.total)}</p></body></html>`;
  const windowRef = openPrintDocument(html);
  if (!windowRef) {
    toast.error("O navegador bloqueou a janela do relatório.");
    return;
  }
  printDocumentWhenReady(windowRef);
}

export function FaturamentoPeriodoTab({
  start, end, requestedClientId, onClearClient, onClosed, onPeriodChange,
}: {
  start: string;
  end: string;
  requestedClientId?: string;
  onClearClient: () => void;
  onClosed: () => void;
  onPeriodChange: (start: string, end: string) => void;
}) {
  const { activeArea } = useWorkspace();
  const billingArea = requestedClientId ? "industrial" : activeArea;
  const { activeTenant, user } = useAuth();
  const queryClient = useQueryClient();
  const { configuracao: billingConfig, error: billingConfigError } = useConfiguracoesGerais();
  const [clientPage, setClientPage] = useState(1);
  const [rollPage, setRollPage] = useState(1);
  const [search, setSearch] = useState("");
  const [selectedClient, setClient] = useState<BillingClient | null>(null);
  const focusedClient = useQuery({
    queryKey: ["billing-period-clients", "focused", activeTenant?.id, user?.id, requestedClientId],
    enabled: Boolean(activeTenant && user && requestedClientId),
    queryFn: async ({ signal }): Promise<BillingClientDetails | null> => {
      const tenantId = activeTenant!.id;
      const id = requestedClientId!;
      const [clientResult, reportResult] = await Promise.all([
        supabase.from("clientes").select("id,razao_social,cpf_cnpj").eq("id", id).eq("tenant_id", tenantId).abortSignal(signal).maybeSingle(),
        supabase.from("configuracoes_cliente").select("tipo_relatorio").eq("cliente_id", id).eq("tenant_id", tenantId).abortSignal(signal).maybeSingle(),
      ]);
      if (clientResult.error) throw clientResult.error;
      if (reportResult.error) throw reportResult.error;
      if (!clientResult.data) return null;
      const { id: cliente_id, razao_social, cpf_cnpj } = clientResult.data;
      return { cliente_id, razao_social, cpf_cnpj, tipo_relatorio: reportResult.data?.tipo_relatorio ?? "detalhado" };
    },
  });
  const client = requestedClientId ? focusedClient.data : selectedClient;
  const { configuracao: customerPayment, isLoading: loadingCustomerPayment } = useConfiguracaoPagamentoCliente(client?.cliente_id ?? null);
  const customerTerms = parseCustomerPaymentTerms(customerPayment);
  const today = getBusinessMinute(new Date()).slice(0, 10);
  const industrial = billingArea === "industrial" || (billingArea === "central" && selectedClient?.classificacao === "industrial");
  const closingDescription = industrial && industrialClosingDescription(customerTerms.frequency, customerTerms.closingDay);
  const closing = useQuery({
    queryKey: ["industrial-closing-period", activeTenant?.id, user?.id, today, customerTerms.frequency, customerTerms.closingDay],
    enabled: Boolean(closingDescription && activeTenant && user),
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("consultar_competencia_industrial", {
        _frequencia: customerTerms.frequency, _dia: customerTerms.closingDay!, _referencia: today,
      }).abortSignal(signal).single();
      if (error) throw error;
      return { start: data.inicio, end: data.fim };
    },
  });
  const suggestedPeriod = closingDescription ? closing.data : suggestBillingPeriod(customerTerms, today);
  const reportLabel = billingReportLabel(client?.tipo_relatorio);
  const maxRolls = billingConfig?.faturamento_limite_rols ?? 200;
  const [selected, setSelected] = useState<Record<string, BillingRol>>({});
  const [draft, setDraft] = useState<ReportDraft | null>(null);
  const previewTable = useMemo(() => draft && draftTable(draft), [draft]);
  const [reviewed, setReviewed] = useState(false);
  const [note, setNote] = useState("");
  const [preparing, setPreparing] = useState(false);
  const commandKey = useRef<{ fingerprint: string; key: string } | null>(null);
  const validPeriod = /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end)
    && end >= start && (Date.parse(end) - Date.parse(start)) / 86400000 <= 366;

  useEffect(() => {
    setClient(null);
  }, [activeArea, activeTenant?.id]);

  useEffect(() => {
    setSelected({});
    setClientPage(1);
    setRollPage(1);
    setDraft(null);
    commandKey.current = null;
  }, [start, end, activeArea, activeTenant?.id]);

  const clients = useQuery({
    queryKey: ["billing-period-clients", activeTenant?.id, user?.id, activeArea, start, end, clientPage],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("consultar_clientes_faturamento_periodo", {
        _area: activeArea, _inicio: start, _fim: end, _pagina: clientPage, _tamanho: PAGE_SIZE,
      }).abortSignal(signal);
      if (error) throw error;
      return readPage<BillingClient>(data);
    },
    enabled: Boolean(activeTenant && user && validPeriod && !requestedClientId),
  });
  const rolls = useQuery({
    queryKey: ["billing-period-rolls", activeTenant?.id, user?.id, billingArea, start, end, client?.cliente_id, rollPage],
    queryFn: async ({ signal }) => {
      if (!client) return { total: 0, items: [] } as Paged<BillingRol>;
      const { data, error } = await supabase.rpc("consultar_rols_faturamento_periodo", {
        _area: billingArea, _cliente_id: client.cliente_id,
        _inicio: start, _fim: end, _pagina: rollPage, _tamanho: PAGE_SIZE,
      }).abortSignal(signal);
      if (error) throw error;
      return readPage<BillingRol>(data);
    },
    enabled: Boolean(activeTenant && user && client && validPeriod),
  });

  const visibleClients = useMemo(() => (clients.data?.items ?? []).filter(row =>
    `${row.razao_social} ${row.cpf_cnpj || ""}`.toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR").trim())
  ), [clients.data?.items, search]);
  const selectedRows = useMemo(() => Object.values(selected), [selected]);
  const selectedTotal = selectedRows.reduce((sum, row) => sum + Number(row.valor_total), 0);
  const selectableRows = useMemo(
    () => (rolls.data?.items ?? []).filter((row) => Boolean(row.lancamento_id) && !row.motivo_bloqueio),
    [rolls.data?.items],
  );
  const selectionOperation = selectedRows[0]?.operacao ?? selectableRows[0]?.operacao;
  const selectablePageRows = selectableRows.filter((row) => !selectionOperation || row.operacao === selectionOperation);
  const selectedOnPage = selectablePageRows.filter((row) => Boolean(row.lancamento_id && selected[row.lancamento_id]));
  const pageSelectionState = selectedOnPage.length === 0
    ? false
    : selectedOnPage.length === selectablePageRows.length ? true : "indeterminate";

  const togglePageSelection = () => {
    const ids = selectablePageRows.map((row) => row.lancamento_id as string);
    if (!ids.length) return;
    if (pageSelectionState === true) {
      setSelected((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !ids.includes(id))));
      return;
    }
    const availableSlots = Math.max(0, maxRolls - selectedRows.length);
    const rowsToAdd = selectablePageRows.filter((row) => !selected[row.lancamento_id as string]);
    if (rowsToAdd.length > availableSlots) toast.error(`A fatura aceita no máximo ${maxRolls} ROLs. Selecione até esse limite.`);
    setSelected((current) => {
      const next = { ...current };
      rowsToAdd.slice(0, availableSlots).forEach((row) => { next[row.lancamento_id as string] = row; });
      return next;
    });
  };

  const closeBilling = useMutation({
    mutationFn: async (current: ReportDraft) => {
      const ids = current.rolls.map(row => row.lancamento_id as string).sort();
      const fingerprint = JSON.stringify([billingArea, current.client.cliente_id, start, end, ids]);
      if (commandKey.current?.fingerprint !== fingerprint) {
        commandKey.current = { fingerprint, key: `billing-period:${crypto.randomUUID()}` };
      }
      const { data, error } = await supabase.rpc("fechar_faturamento_rols", {
        _area: billingArea, _cliente_id: current.client.cliente_id,
        _periodo_inicio: start, _periodo_fim: end, _lancamento_ids: ids,
        _idempotency_key: commandKey.current.key, _observacao: note.trim() || null,
      });
      if (error) throw error;
      if (!data || typeof data !== "object" || !("id" in data)) throw new Error("Fechamento sem confirmação do servidor.");
      return data;
    },
    onSuccess: async () => {
      commandKey.current = null;
      setDraft(null);
      setSelected({});
      setReviewed(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["billing-period-clients"] }),
        queryClient.invalidateQueries({ queryKey: ["billing-period-rolls"] }),
        queryClient.invalidateQueries({ queryKey: ["faturas"] }),
        queryClient.invalidateQueries({ queryKey: ["central-pending-rol-summary"] }),
      ]);
      toast.success("Fatura criada com os ROLs conferidos.");
      onClosed();
    },
    onError: (error: Error) => toast.error(error.message || "Não foi possível fechar o faturamento."),
  });

  const prepareReport = async () => {
    if (!client || selectedRows.length === 0 || selectedRows.length > maxRolls || !activeTenant || billingConfigError || !billingConfig) return;
    setPreparing(true);
    try {
      const ids = selectedRows.map(row => row.lancamento_id as string);
      const { data, error } = await supabase.from("lancamentos")
        .select("id, valor_total, itens:itens_lancamento!itens_lancamento_lancamento_id_fkey(id, produto_nome, quantidade, unidade, preco_unitario, subtotal)")
        .eq("tenant_id", activeTenant.id).in("id", ids);
      if (error) throw error;
      if (!data || data.length !== ids.length) throw new Error("Alguns lançamentos não estão disponíveis. Atualize a lista.");
      const itemsByLaunch: Record<string, BillingItem[]> = {};
      for (const launch of data) {
        const items = (launch.itens || []) as BillingItem[];
        const itemTotal = items.reduce((sum, item) => sum + Number(item.subtotal), 0);
        if (!items.length || Math.abs(itemTotal - Number(launch.valor_total)) > 0.01) {
          throw new Error("Os itens de um ROL não conferem com o valor cobrado. Revise o PDV.");
        }
        itemsByLaunch[launch.id] = items;
      }
      setDraft({ client, rolls: selectedRows, itemsByLaunch, total: selectedTotal });
      setReviewed(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao preparar o relatório.");
    } finally {
      setPreparing(false);
    }
  };

  const selectClient = (value: BillingClient) => {
    setClient(value);
    setSelected({});
    setRollPage(1);
    setDraft(null);
    setNote("");
  };
  const toggleRol = (row: BillingRol) => {
    if (!row.lancamento_id || row.motivo_bloqueio) return;
    setSelected(current => {
      if (current[row.lancamento_id!]) {
        const next = { ...current };
        delete next[row.lancamento_id!];
        return next;
      }
      if (Object.keys(current).length >= maxRolls) {
        toast.error(`Feche no máximo ${maxRolls} ROLs por fatura.`);
        return current;
      }
      if (Object.values(current).some(selectedRow => selectedRow.operacao !== row.operacao)) {
        toast.error("Selecione ROLs de uma operação por fatura: Doméstico ou Industrial.");
        return current;
      }
      return { ...current, [row.lancamento_id!]: row };
    });
  };

  if (!validPeriod) return <p role="alert" className="text-sm text-destructive">Informe um intervalo válido de até 366 dias.</p>;

  return <div className="space-y-3">
    {billingConfigError && <p role="alert" className="text-sm text-destructive">Não foi possível ler o limite de faturamento. Confira a conexão antes de fechar uma fatura.</p>}
    <div className="rounded-lg border bg-muted/25 px-3 py-2 text-sm text-muted-foreground">
      O período usa a data de abertura do ROL. Selecione ROLs faturáveis de uma operação por fatura.
    </div>
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(260px,2fr)_minmax(300px,3fr)]">
      {requestedClientId ? <section className="min-w-0 space-y-2.5 rounded-lg border bg-card p-3" aria-label="Cliente do fechamento industrial">
        <h2 className="font-semibold">Fechamento industrial por cliente</h2>
        {focusedClient.isLoading ? <p role="status">Carregando cliente…</p>
          : focusedClient.isError ? <div role="alert" className="space-y-2 text-sm"><p>Não foi possível consultar o cliente.</p><Button size="sm" variant="outline" onClick={() => void focusedClient.refetch()}>Tentar novamente</Button></div>
          : client ? <p className="break-words text-sm font-medium">{client.razao_social}</p>
          : <p className="text-sm text-muted-foreground">Cliente indisponível para a empresa atual.</p>}
        <Button size="sm" variant="outline" onClick={onClearClient}>Ver todos os clientes</Button>
      </section> : <section className="min-w-0 space-y-2.5 rounded-lg border bg-card p-3" aria-label="Clientes com movimento">
        <div className="flex items-center justify-between"><h2 className="font-semibold">Clientes com movimento</h2><span className="text-sm text-muted-foreground">{clients.data?.total ?? 0} cliente(s)</span></div>
        <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input className="pl-9" value={search} onChange={event => setSearch(event.target.value)} placeholder="Filtrar clientes desta página" aria-label="Filtrar clientes desta página" /></div>
        {clients.isLoading ? <p role="status" className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />Consultando movimentos...</p>
          : clients.error ? <div role="alert" className="space-y-2 text-sm"><p>Não foi possível consultar as empresas: {clients.error.message}</p><Button variant="outline" onClick={() => void clients.refetch()}>Tentar novamente</Button></div>
          : clients.data?.total === 0 ? <p className="rounded-lg border p-4 text-sm text-muted-foreground">Nenhum ROL aberto neste período.</p>
          : visibleClients.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum cliente corresponde ao filtro nesta página.</p>
          : visibleClients.map(row => <button key={row.cliente_id} type="button" aria-pressed={client?.cliente_id === row.cliente_id} onClick={() => selectClient(row)}
              className={`w-full rounded-md border px-3 py-2 text-left transition-colors hover:bg-muted/50 ${client?.cliente_id === row.cliente_id ? "border-primary bg-primary/5" : "bg-card"}`}>
              <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"><span className="font-semibold text-foreground">{row.razao_social}</span><span className="text-xs font-medium text-muted-foreground">{clientClassificationLabel(row.classificacao)} · {row.movimentos} ROL(s)</span></span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{row.cpf_cnpj || "Sem documento"} · <strong className="text-foreground">{money.format(Number(row.valor_faturavel))} a faturar</strong> · {row.faturaveis} de {row.movimentos} ROLs elegíveis{row.nao_faturaveis > 0 ? ` · ${row.nao_faturaveis} bloqueado(s)` : ""}</span>
            </button>)}
        <div className="flex items-center justify-between gap-2 text-sm">
          <Button variant="outline" size="sm" disabled={clientPage <= 1} onClick={() => setClientPage(page => page - 1)}><ChevronLeft className="mr-1 h-4 w-4" />Anterior</Button>
          <span>Página {clientPage} de {Math.max(1, Math.ceil((clients.data?.total ?? 0) / PAGE_SIZE))}</span>
          <Button variant="outline" size="sm" disabled={clientPage * PAGE_SIZE >= (clients.data?.total ?? 0)} onClick={() => setClientPage(page => page + 1)}>Próxima<ChevronRight className="ml-1 h-4 w-4" /></Button>
        </div>
      </section>}

      <section className="min-w-0 space-y-3 rounded-lg border bg-card p-3" aria-label="ROLs do cliente selecionado">
        <div><h2 className="font-semibold">Conferência de ROLs</h2><p className="text-sm text-muted-foreground">{client ? client.razao_social : "Selecione um cliente para conferir os valores e o motivo de cada bloqueio."}</p></div>
        {client && <>
          <div className="rounded-lg border bg-card p-3 text-sm space-y-2">
            <p>Relatório: <strong>{reportLabel ?? client.tipo_relatorio}</strong> · Método preferido: <strong>{customerTerms.preferredMethod ? PAYMENT_METHOD_LABELS[customerTerms.preferredMethod] : "não definido"}</strong></p>
            {loadingCustomerPayment ? <p>Consultando ciclo do cliente...</p> : <p>Ciclo: <strong>{customerTerms.condition === "faturado" ? BILLING_FREQUENCY_LABELS[customerTerms.frequency] : "Pagamento no PDV"}</strong>{suggestedPeriod ? ` · último período completo: ${dateLabel(suggestedPeriod.start)} a ${dateLabel(suggestedPeriod.end)}` : ""}</p>}
            {customerTerms.conditionConfigured && <p>{PAYMENT_CONDITION_LABELS[customerTerms.condition]}{customerPayment?.prazo_apos_emissao_dias ? ` · Vencimento em ${customerPayment.prazo_apos_emissao_dias} dias corridos após a emissão` : ""}</p>}
            {closingDescription && <p className="text-muted-foreground">{closingDescription}</p>}
            {closingDescription && closing.isError && <Button type="button" size="sm" variant="outline" onClick={() => void closing.refetch()}>Tentar carregar a competência novamente</Button>}
            {suggestedPeriod && (suggestedPeriod.start !== start || suggestedPeriod.end !== end) && <Button type="button" size="sm" variant="outline" onClick={() => onPeriodChange(suggestedPeriod.start, suggestedPeriod.end)}>Usar período sugerido</Button>}
          </div>
          {rolls.isLoading ? <p role="status" className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />Carregando ROLs...</p>
            : rolls.error ? <div role="alert" className="space-y-2 text-sm"><p>Falha ao consultar ROLs: {rolls.error.message}</p><Button variant="outline" onClick={() => void rolls.refetch()}>Tentar novamente</Button></div>
            : rolls.data?.items.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum ROL desta empresa no intervalo.</p>
            : <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <Checkbox checked={pageSelectionState} onCheckedChange={togglePageSelection} disabled={selectablePageRows.length === 0 || rolls.isFetching} aria-label="Selecionar ROLs faturáveis desta página" />
                  Selecionar elegíveis desta página
                </label>
                <span className="text-xs text-muted-foreground">{selectablePageRows.length} elegível(is) · até {maxRolls} por fatura</span>
              </div>
              {rolls.data?.items.map(row => <label key={row.ordem_id}
                className={`flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2 ${row.motivo_bloqueio || !row.lancamento_id ? "bg-muted/30" : "bg-card"}`}>
                <Checkbox checked={Boolean(row.lancamento_id && selected[row.lancamento_id])} onCheckedChange={() => toggleRol(row)} disabled={Boolean(row.motivo_bloqueio || !row.lancamento_id)} aria-label={`Selecionar ROL ${row.numero}`} />
                <span className="min-w-0 flex-1"><span className="block font-medium">ROL {row.numero} · {dateLabel(row.data_retirada)} · {row.operacao === "industrial" ? "Industrial" : "Doméstico"}</span>
                  <span className="block text-xs text-muted-foreground">{row.motivo_bloqueio || (!row.lancamento_id ? "Lançamento do PDV ausente" : "Pronto para conferência")} · {row.status}</span></span>
                <strong className="whitespace-nowrap text-sm">{money.format(Number(row.valor_total))}</strong>
              </label>)}</div>}
          <div className="flex items-center justify-between gap-2 text-sm">
            <Button variant="outline" size="sm" disabled={rollPage <= 1} onClick={() => setRollPage(page => page - 1)}><ChevronLeft className="mr-1 h-4 w-4" />Anterior</Button>
            <span>Página {rollPage} de {Math.max(1, Math.ceil((rolls.data?.total ?? 0) / PAGE_SIZE))}</span>
            <Button variant="outline" size="sm" disabled={rollPage * PAGE_SIZE >= (rolls.data?.total ?? 0)} onClick={() => setRollPage(page => page + 1)}>Próxima<ChevronRight className="ml-1 h-4 w-4" /></Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
            <div><p className="font-semibold">{selectedRows.length} ROL(s) selecionado(s)</p><p className="text-sm text-muted-foreground">Total {money.format(selectedTotal)}</p></div>
            <Button disabled={!selectedRows.length || preparing || !billingConfig || Boolean(billingConfigError) || !reportLabel} onClick={() => void prepareReport()}>
              {preparing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileCheck2 className="mr-2 h-4 w-4" />}Conferir relatório
            </Button>
          </div>
          {!reportLabel && <p role="alert" className="text-sm text-destructive">Modelo de relatório desconhecido ({client.tipo_relatorio}). Selecione um modelo em Clientes → Configuração.</p>}
        </>}
      </section>
    </div>

    <Dialog open={Boolean(draft)} onOpenChange={open => { if (!open) setDraft(null); }}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        {draft && previewTable && <>
          <DialogHeader><DialogTitle>Conferir relatório antes de fechar</DialogTitle><DialogDescription>{draft.client.razao_social} · {dateLabel(start)} a {dateLabel(end)} · {draft.rolls.length} ROL(s)</DialogDescription></DialogHeader>
          {["mapa", "mapa_mensal"].includes(draft.client.tipo_relatorio) && <p className="text-sm">ROLs selecionados: {draft.rolls.map(roll => roll.numero).join(", ")}</p>}
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <caption className="p-2 text-left font-semibold">{billingReportLabel(draft.client.tipo_relatorio)}</caption>
              <thead className="bg-muted"><tr>{previewTable.headers.map(label => <th key={label} className="whitespace-nowrap p-2 text-left">{label}</th>)}</tr></thead>
              <tbody>{previewTable.rows.map((row, index) => <tr key={index} className="border-t">
                {billingReportCells(previewTable, row).map((cell, column) => <td key={column} className="p-2">{cell}</td>)}
              </tr>)}</tbody>
            </table>
          </div>
          <p className="text-right text-lg font-bold">Total a faturar: {money.format(draft.total)}</p>
          {billingConfig?.faturamento_relatorios_ativo && <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => printReport(draft, start, end)}><FileDown className="mr-2 h-4 w-4" />Abrir relatório / salvar PDF</Button><Button variant="outline" onClick={() => downloadCsv(draft, start, end)}>Baixar planilha CSV</Button></div>}
          <div className="space-y-2"><Label htmlFor="billing-note">Observação da fatura (opcional)</Label><Textarea id="billing-note" maxLength={2000} value={note} onChange={event => setNote(event.target.value)} /></div>
          <label className="flex items-start gap-3 text-sm"><Checkbox checked={reviewed} onCheckedChange={value => setReviewed(value === true)} /><span>Conferi os ROLs, itens, período e valor. Aprovo a criação da fatura com estes dados.</span></label>
          <div className="flex justify-end"><Button disabled={!reviewed || closeBilling.isPending} onClick={() => void closeBilling.mutateAsync(draft).catch(() => undefined)}>
            {closeBilling.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Aprovar e fechar fatura
          </Button></div>
        </>}
      </DialogContent>
    </Dialog>
  </div>;
}
