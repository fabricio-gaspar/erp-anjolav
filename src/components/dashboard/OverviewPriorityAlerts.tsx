import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, CalendarClock, Package, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useUltimoCaixaFechado } from "@/hooks/useCaixa";
import { useIsAdmin } from "@/hooks/usePermissoesUsuario";
import { useIndustrialClosingAlerts, useOverviewStockAlerts, useCashClosingSchedule } from "@/hooks/useOverviewAlerts";
import type { BillingClosing, StockAlertGroup } from "@/hooks/useOverviewAlerts";
import { useAdminContext } from "@/contexts/AdminContext";
import { adminScopedHref, type OperationFilter } from "@/lib/operations";
import { billingClosingLink, cashClosingDifference, getBusinessMinute, getCashClosingState } from "@/lib/overviewAlerts";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const quantity = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const closingGroups = [
  { key: "late", title: "Atrasados", className: "text-destructive" },
  { key: "today", title: "Hoje", className: "text-foreground" },
  { key: "soon", title: "Próximos 7 dias", className: "text-foreground" },
] as const;
const dateLabel = (iso: string) => iso.split("-").reverse().join("/");

interface CashProps {
  openCash: { data_abertura: string } | null | undefined;
  cashLoading: boolean;
  cashFailed: boolean;
}

function AlertError({ message, retry }: { message: string; retry: () => void }) {
  return <div role="alert" className="space-y-1 text-sm">
    <p className="text-destructive">{message}</p>
    <Button size="sm" variant="outline" type="button" onClick={retry}>Tentar novamente</Button>
  </div>;
}

function CashClosingAlert({ openCash, cashLoading, cashFailed }: CashProps) {
  const { operation } = useAdminContext();
  const schedule = useCashClosingSchedule(true);
  const latest = useUltimoCaixaFechado();
  const admin = useIsAdmin();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 20_000);
    return () => window.clearInterval(interval);
  }, []);

  const state = getCashClosingState(openCash?.data_abertura, schedule.data ?? null, now);
  const record = latest.data?.fechamento_resumo;
  const summary = record && typeof record === "object" && !Array.isArray(record) ? record : null;
  const difference = cashClosingDifference(summary, latest.data?.diferenca ?? null);
  const latestDate = latest.data?.data_fechamento;

  return <article className="min-w-0 space-y-3 p-4">
    <h3 className="flex items-center gap-2 font-semibold"><Wallet aria-hidden="true" className="h-4 w-4 text-primary" /> Fechamento do caixa</h3>
    {cashLoading ? <p role="status" className="text-sm text-muted-foreground">Consultando situação do caixa…</p>
      : cashFailed ? <p role="alert" className="text-sm text-destructive">Não foi possível consultar a situação do caixa.</p>
      : <p className={state === "overdue" ? "text-sm font-semibold text-destructive" : "text-sm font-semibold"}>
        {state === "overdue" ? "Fechamento em atraso" : state === "closed" ? "Caixa fechado" : "Caixa aberto"}
      </p>}
    {schedule.isLoading ? <p role="status" className="text-sm text-muted-foreground">Consultando horário previsto…</p>
      : schedule.isError ? <AlertError message="Não foi possível consultar o horário previsto." retry={() => void schedule.refetch()} />
      : schedule.data ? <p className="text-sm text-muted-foreground">Horário previsto {schedule.data} (São Paulo)</p>
      : <p className="text-sm text-muted-foreground">Horário de fechamento sem configuração.
          {admin.data === true && <> <Link className="font-medium text-primary underline" to={adminScopedHref("/admin/configuracoes?tab=caixa", operation)}>Configurar</Link></>}
        </p>}
    {latest.isError ? <AlertError message="Não foi possível consultar a última conferência." retry={() => void latest.refetch()} />
      : difference > 0 && latestDate && <p className="rounded-md border px-3 py-2 text-sm text-destructive">
        Diferença na última conferência ({dateLabel(getBusinessMinute(new Date(latestDate)).slice(0, 10))}) <strong>{money.format(difference)}</strong>
      </p>}
    <Button asChild variant="outline" size="sm"><Link to={adminScopedHref("/admin/financeiro/caixas", operation)}>Ver caixas</Link></Button>
  </article>;
}

interface ClosingContext {
  pdv?: boolean;
  operation?: OperationFilter;
}

function ClosingRow({ item, pdv, operation = "all" }: ClosingContext & { item: BillingClosing }) {
  return <li>
    <Link className="block rounded-md border px-3 py-2 text-sm hover:bg-muted focus-visible:outline-primary"
      to={adminScopedHref(billingClosingLink(item.cliente_id, item.inicio, item.fim, pdv), operation)}>
      <span className="block break-words font-semibold">{item.razao_social}</span>
      <span className="block text-xs text-muted-foreground">{dateLabel(item.inicio)} a {dateLabel(item.fim)} · {item.quantidade} ROL(s) · Conferência em {dateLabel(item.data_fechamento)}</span>
      <span className="block text-xs font-semibold tabular-nums">{money.format(item.valor)}</span>
    </Link>
  </li>;
}

export function IndustrialClosingAlert(context: ClosingContext) {
  const alerts = useIndustrialClosingAlerts(true);
  const today = alerts.data?.hoje ?? "";
  const grouped: Record<(typeof closingGroups)[number]["key"], BillingClosing[]> = { late: [], today: [], soon: [] };
  for (const item of alerts.data?.items ?? []) {
    grouped[item.data_fechamento < today ? "late" : item.data_fechamento === today ? "today" : "soon"].push(item);
  }

  return <article className="min-w-0 space-y-3 p-4">
    <h3 className="flex items-center gap-2 font-semibold"><CalendarClock aria-hidden="true" className="h-4 w-4 text-primary" /> Faturamento industrial</h3>
    {alerts.isLoading ? <p role="status" className="text-sm text-muted-foreground">Consultando fechamentos…</p>
      : alerts.isError ? <AlertError message="Não foi possível consultar os fechamentos industriais." retry={() => void alerts.refetch()} />
      : alerts.data?.items.length ? closingGroups.map(({ key, title, className }) => {
        const rows = grouped[key];
        if (!rows.length) return null;
        return <div key={key} className="space-y-2">
          <h4 className={`text-sm font-semibold ${className}`}>{title} ({rows.length})</h4>
          <ul className="space-y-1.5">{rows.slice(0, 3).map(item => <ClosingRow {...context} key={item.cliente_id + item.fim} item={item} />)}</ul>
          {rows.length > 3 && <details><summary className="cursor-pointer text-sm text-primary">Ver mais {rows.length - 3}</summary>
            <ul className="mt-1.5 space-y-1.5">{rows.slice(3).map(item => <ClosingRow {...context} key={item.cliente_id + item.fim} item={item} />)}</ul>
          </details>}
        </div>;
      }) : <p className="text-sm text-muted-foreground">Nenhum fechamento industrial com ROLs elegíveis até os próximos 7 dias.</p>}
  </article>;
}

function StockList({ title, group, critical }: { title: string; group: StockAlertGroup; critical?: boolean }) {
  if (group.total === 0) return null;
  return <div className="space-y-1.5">
    <h4 className={critical ? "text-sm font-semibold text-destructive" : "text-sm font-semibold"}>{title} ({group.total})</h4>
    <ul className="divide-y rounded-md border px-3">
      {group.items.map(item => <li key={item.id} className="py-2 text-sm">
        <span className="block break-words font-semibold">{item.nome}</span>
        <span className="block text-xs text-muted-foreground">
          Saldo {quantity.format(item.saldo)}{item.unidade && ` ${item.unidade}`}
          {item.minimo !== null && ` · Mínimo ${quantity.format(item.minimo)}`}
          {item.repor > 0 && ` · Repor ${quantity.format(item.repor)}`}
        </span>
      </li>)}
    </ul>
  </div>;
}

function StockAlert() {
  const { operation } = useAdminContext();
  const alerts = useOverviewStockAlerts(true);
  const stock = alerts.data;
  return <article className="min-w-0 space-y-3 p-4">
    <h3 className="flex items-center gap-2 font-semibold"><Package aria-hidden="true" className="h-4 w-4 text-primary" /> Estoque</h3>
    {alerts.isLoading ? <p role="status" className="text-sm text-muted-foreground">Consultando saldos…</p>
      : alerts.isError ? <AlertError message="Não foi possível consultar os saldos." retry={() => void alerts.refetch()} />
      : stock && (stock.zerados.total > 0 || stock.baixos.total > 0)
        ? <><StockList title="Zerado" group={stock.zerados} critical /><StockList title="Abaixo do mínimo" group={stock.baixos} /></>
        : <p className="text-sm text-muted-foreground">Nenhum insumo ativo zerado ou abaixo do mínimo.</p>}
    <Button asChild variant="outline" size="sm"><Link to={adminScopedHref("/admin/estoque", operation)}>Abrir estoque</Link></Button>
  </article>;
}

export function OverviewPriorityAlerts({ showCash, showBilling, showStock, ...cash }: CashProps & {
  showCash: boolean;
  showBilling: boolean;
  showStock: boolean;
}) {
  const { operation } = useAdminContext();
  if (!showCash && !showBilling && !showStock) return null;
  return <section aria-labelledby="overview-priority" className="space-y-3">
    <h2 id="overview-priority" className="flex items-center gap-2 text-lg font-bold">
      <Bell aria-hidden="true" className="h-5 w-5 text-primary" /> Avisos prioritários
    </h2>
    <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {showCash && <CashClosingAlert {...cash} />}
      {showBilling && <IndustrialClosingAlert operation={operation} />}
      {showStock && <StockAlert />}
    </div>
  </section>;
}
