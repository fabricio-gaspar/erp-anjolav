import { useId, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Printer, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { usePermissaoModulo } from "@/hooks/usePermissoesUsuario";
import { supabase } from "@/integrations/supabase/client";
import { buildCashCustomerReport, cashMethodLabel, type CashCustomerMovement } from "@/lib/cashCustomerReport";
import { downloadCsv } from "@/lib/csvExport";
import { normalizeFinancialAccountDate } from "@/lib/financialAccountDirectory";
import { getBusinessMinute } from "@/lib/overviewAlerts";
import { escapeHtml, openPrintDocument, printDocumentWhenReady } from "@/lib/safePrint";

const PAGE_SIZE = 50;
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const currency = (cents: number | undefined) => cents === undefined ? "—" : money.format(cents / 100);
const dayLabel = (day: string) => day.split("-").reverse().join("/");
const reportTitle = "Caixa por cliente e forma de pagamento";

export function CashCustomerReport() {
  const id = useId();
  const permission = usePermissaoModulo(["caixa", "faturamento", "relatorios"]);
  const { activeArea } = useWorkspace();
  const { activeTenant, session } = useAuth();
  const [start, setStart] = useState(() => getBusinessMinute(new Date()).slice(0, 10));
  const [end, setEnd] = useState(start);
  const [mode, setMode] = useState<"relatorio" | "analise">("analise");
  const [porData, setPorData] = useState(false);
  const [incluirAjustes, setIncluirAjustes] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [page, setPage] = useState(1);
  const dateRangeValid = Boolean(normalizeFinancialAccountDate(start) && normalizeFinancialAccountDate(end) && start <= end);

  const query = useQuery({
    queryKey: ["cash-customer-report", activeTenant?.id, session?.user.id, activeArea, start, end],
    enabled: Boolean(submitted && dateRangeValid && activeTenant?.id && session && permission.allowed),
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("consultar_caixa_por_cliente", {
        _area: activeArea, _inicio: start, _fim: end,
      }).abortSignal(signal);
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("O servidor não retornou um relatório válido.");
      const entries = data as unknown as CashCustomerMovement[];
      if (entries.some(entry => !Number.isSafeInteger(entry.centavos) || typeof entry.metodo !== "string"
        || !["recebimento", "estorno", "suprimento", "sangria"].includes(entry.evento))) {
        throw new Error("O servidor retornou valores de caixa inválidos.");
      }
      return entries;
    },
  });

  if (permission.isLoading) return <p role="status">Verificando acesso ao relatório…</p>;
  if (!permission.allowed) return <p role="alert">Seu perfil não possui acesso a este relatório de caixa.</p>;

  const errorCode = query.error && "code" in query.error ? query.error.code : null;
  const report = submitted && query.data && !query.isError && !query.isFetching
    ? buildCashCustomerReport(query.data, { porData, incluirAjustes }) : null;
  const isMatrix = mode === "analise";
  const headings = [
    ...(porData ? ["Data"] : []), "Cliente",
    ...(isMatrix ? (report?.methods ?? []).map(cashMethodLabel)
      : ["Forma de pagamento", "Recebido", "Estornado", ...(incluirAjustes ? ["Suprimentos", "Sangrias"] : [])]),
    "Total líquido",
  ];
  const rows = report
    ? isMatrix ? report.matrix.map(row => [
      ...(porData ? [dayLabel(row.dia)] : []), row.cliente, ...report.methods.map(method => currency(row.valores[method])), currency(row.total),
    ]) : report.details.map(row => [
      ...(porData ? [dayLabel(row.dia)] : []), row.cliente, cashMethodLabel(row.metodo), currency(row.recebimento), currency(row.estorno),
      ...(incluirAjustes ? [currency(row.suprimento), currency(row.sangria)] : []), currency(row.total),
    ])
    : [];
  const totalRow = report ? [
    ...(porData ? [""] : []), "Total geral",
    ...(isMatrix ? report.methods.map(method => currency(report.methodTotals[method]))
      : ["", currency(report.totals.recebimento), currency(report.totals.estorno),
        ...(incluirAjustes ? [currency(report.totals.suprimento), currency(report.totals.sangria)] : [])]),
    currency(report.totals.total),
  ] : [];
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const displayedPage = Math.min(page, totalPages);
  const operationLabel = activeArea === "central" ? "Geral" : activeArea === "industrial" ? "Industrial" : "Doméstico";

  const consult = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!dateRangeValid) return;
    setPage(1);
    if (submitted) void query.refetch();
    else setSubmitted(true);
  };
  const changePeriod = (setValue: (next: string) => void) => (next: string) => {
    setSubmitted(false);
    setValue(next);
  };
  const exportCsv = () => downloadCsv(`caixa-por-cliente-${start}-${end}.csv`, [...rows, totalRow],
    headings.map((header, index) => ({ header, value: (row: string[]) => row[index] })));
  const printReport = () => {
    const header = headings.map(text => `<th>${escapeHtml(text)}</th>`).join("");
    const printRow = (cells: string[]) => `<tr>${cells.map(cell => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`;
    const popup = openPrintDocument(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${reportTitle}</title><style>
      @page{size:A4 landscape;margin:9mm}body{font:11px Arial,sans-serif;color:#111}h1{font-size:18px}table{width:100%;border-collapse:collapse}
      th,td{padding:4px 5px;border:1px solid #aaa}th,tfoot{font-weight:bold;background:#eee}td{text-align:right}td:nth-child(${porData ? 2 : 1}){text-align:left}
      tr{break-inside:avoid}</style></head><body><h1>${reportTitle}</h1>
      <p>${escapeHtml(activeTenant?.name ?? "")} · ${operationLabel} · ${dayLabel(start)} a ${dayLabel(end)} · ${isMatrix ? "Análise" : "Relatório"} · ${incluirAjustes ? "Com suprimentos e sangrias" : "Recebimentos líquidos de estornos"}</p>
      <table><thead><tr>${header}</tr></thead><tbody>${rows.map(printRow).join("")}</tbody><tfoot>${printRow(totalRow)}</tfoot></table></body></html>`);
    if (!printDocumentWhenReady(popup)) toast.error("Permita a abertura da janela para imprimir.");
  };

  return <div className="min-w-0 space-y-4">
    <form onSubmit={consult} className="rounded-lg border bg-muted/20 p-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[1fr_2fr_1fr]">
        <fieldset className="min-w-0 space-y-2">
          <legend className="mb-2 text-sm font-semibold">Tipo</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="radio" name={`${id}-modo`} checked={mode === "relatorio"} onChange={() => { setMode("relatorio"); setPage(1); }} />Relatório</label>
            <label className="flex items-center gap-2"><input type="radio" name={`${id}-modo`} checked={isMatrix} onChange={() => { setMode("analise"); setPage(1); }} />Análise</label>
          </div>
        </fieldset>
        <fieldset className="min-w-0">
          <legend className="mb-2 text-sm font-semibold">Período</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <div><Label htmlFor={`${id}-inicio`}>Data inicial</Label><Input id={`${id}-inicio`} required type="date" value={start} onChange={e => changePeriod(setStart)(e.target.value)} /></div>
            <div><Label htmlFor={`${id}-fim`}>Data final</Label><Input id={`${id}-fim`} required type="date" min={start || undefined} value={end} onChange={e => changePeriod(setEnd)(e.target.value)} /></div>
          </div>
        </fieldset>
        <fieldset className="min-w-0 space-y-2">
          <legend className="mb-2 text-sm font-semibold">Agrupar por</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="radio" name={`${id}-grupo`} checked={porData} onChange={() => { setPorData(true); setPage(1); }} />Data</label>
            <label className="flex items-center gap-2"><input type="radio" name={`${id}-grupo`} checked={!porData} onChange={() => { setPorData(false); setPage(1); }} />Total do período</label>
          </div>
        </fieldset>
      </div>
      <label className="mt-4 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={incluirAjustes} onChange={e => { setIncluirAjustes(e.target.checked); setPage(1); }} />Incluir suprimentos e sangrias
      </label>
      <p className="mt-2 text-xs text-muted-foreground">Os valores consideram os recebimentos registrados, com os estornos descontados. {activeArea !== "central" && "Ajustes sem operação pertencem ao relatório Geral."}</p>
      {!dateRangeValid && <p role="alert" className="mt-2 text-sm text-destructive">Informe um período válido. A data final deve ser igual ou posterior à inicial.</p>}
      <Button type="submit" className="mt-4 gap-2" disabled={!dateRangeValid || query.isFetching}><Search className="h-4 w-4" />Consultar</Button>
    </form>
    {submitted && query.isFetching && <p role="status" className="text-sm">Carregando relatório de caixa…</p>}
    {submitted && query.isError && <div role="alert" className="rounded-md border p-3 text-sm">
      <p>{errorCode === "54000" ? "O período contém resultados demais. Reduza o intervalo para obter o relatório completo."
        : errorCode === "42501" ? "Seu perfil não pode consultar esta operação."
          : "Não foi possível carregar o relatório de caixa. Confira a conexão e tente novamente."}</p>
      <Button className="mt-2" variant="outline" size="sm" onClick={() => void query.refetch()}>Tentar novamente</Button>
    </div>}
    {report && (rows.length === 0 ? <p className="rounded-lg border p-4 text-sm">Nenhum recebimento ou movimento selecionado no período.</p>
      : <section aria-label="Resultado do caixa por cliente" className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm"><strong>{currency(report.totals.total)}</strong> líquidos · {operationLabel} · {rows.length} linha(s)</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={exportCsv}><Download className="mr-2 h-4 w-4" />CSV</Button>
            <Button size="sm" variant="outline" onClick={printReport}><Printer className="mr-2 h-4 w-4" />Imprimir</Button>
          </div>
        </div>
        <div className="overflow-x-auto rounded-lg border" tabIndex={0} role="region" aria-label="Tabela de recebimentos">
          <table className="w-full text-sm tabular-nums">
            <thead className="bg-muted/60">
              <tr>{headings.map((heading, index) => <th scope="col" key={heading} className={`whitespace-nowrap border-b px-3 py-2 ${index > Number(porData) ? "text-right" : "text-left"}`}>{heading}</th>)}</tr>
            </thead>
            <tbody>{rows.slice((displayedPage - 1) * PAGE_SIZE, displayedPage * PAGE_SIZE).map((row, index) => (
              <tr className="border-b even:bg-muted/20" key={index}>{row.map((cell, column) => column === Number(porData)
                ? <th scope="row" key={column} className="min-w-40 px-3 py-2 text-left font-medium">{cell}</th>
                : <td key={column} className={`whitespace-nowrap px-3 py-2 ${column === 0 ? "" : "text-right"} ${column === row.length - 1 ? "bg-muted/40 font-semibold" : ""}`}>{cell}</td>)}</tr>
            ))}</tbody>
            <tfoot className="bg-muted/70 font-semibold"><tr>{totalRow.map((cell, column) => <td className={`whitespace-nowrap px-3 py-2 ${column > Number(porData) ? "text-right" : ""}`} key={column}>{cell}</td>)}</tr></tfoot>
          </table>
        </div>
        {totalPages > 1 && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <Button size="sm" variant="outline" disabled={displayedPage <= 1} onClick={() => setPage(displayedPage - 1)}>Anterior</Button>
          <span>Página {displayedPage} de {totalPages}</span>
          <Button size="sm" variant="outline" disabled={displayedPage >= totalPages} onClick={() => setPage(displayedPage + 1)}>Próxima</Button>
        </div>}
      </section>)}
  </div>;
}
