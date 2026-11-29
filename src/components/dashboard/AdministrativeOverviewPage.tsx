import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Banknote, CalendarDays, Factory, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { useAdminContext } from "@/contexts/AdminContext";
import { legacyAreaFromOperation } from "@/lib/operations";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AppLayout } from "@/components/layout/AppLayout";
import { OverviewPriorityAlerts } from "@/components/dashboard/OverviewPriorityAlerts";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAccessibleWorkspaces } from "@/hooks/useAccessibleWorkspaces";
import { useAdministrativeOverview } from "@/hooks/useAdministrativeOverview";
import { useCaixaAberto } from "@/hooks/useCaixa";
import { useContasReceberUnificado } from "@/hooks/useContasReceberUnificado";
import { useFilteredAgendamentos } from "@/hooks/useFilteredAgendamentos";
import { useTemPermissaoModulo } from "@/hooks/usePermissoesUsuario";
import { getBusinessMinute } from "@/lib/overviewAlerts";
import { offsetOverviewDate, overviewDateRange, overviewLink, type DueBucket, type DueTotals } from "@/lib/overviewSummary";
import { invalidateDashboardQueries } from "@/lib/queryDefaults";
import type { WorkspaceArea } from "@/lib/appRoutes";
import "@/styles/admin-overview.css";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const periods = [
  { value: "atrasado", label: "Atrasados" },
  { value: "hoje", label: "Hoje" },
  { value: "proximo", label: "Próximos 7 dias" },
] as const;

interface Metric {
  label: string;
  value: string | number;
  detail?: string;
  outstanding?: boolean;
}

interface Deadline extends Metric {
  href?: string;
}

function Summary({ title, icon: Icon, metrics, empty }: {
  title: string;
  icon: typeof Banknote;
  metrics: Metric[];
  empty: string;
}) {
  return <section aria-label={title} className="overview-summary">
    <h2 className="flex items-center gap-2 text-base font-semibold"><Icon aria-hidden="true" className="h-5 w-5 text-primary" />{title}</h2>
    {metrics.length > 0 ? <dl className="divide-y divide-border">
      {metrics.map(metric => <div key={metric.label} className="overview-summary__row" data-outstanding={metric.outstanding || undefined}>
        <dt><span className="block text-sm font-medium">{metric.label}</span>
          {metric.detail && <span className="block text-xs text-muted-foreground">{metric.detail}</span>}
        </dt>
        <dd className="text-right text-lg font-bold tabular-nums">{metric.value}</dd>
      </div>)}
    </dl> : <p className="p-4 text-sm text-muted-foreground">{empty}</p>}
  </section>;
}

function DeadlineRow({ item }: { item: Deadline }) {
  const content = <>
    <div className="min-w-0">
      <h3 className="text-sm font-semibold">{item.label}</h3>
      {item.detail && <p className="mt-0.5 text-xs text-muted-foreground">{item.detail}</p>}
    </div>
    <div className="flex shrink-0 items-center gap-2 text-sm font-bold tabular-nums">
      {item.value}{item.href && <ArrowUpRight aria-hidden="true" className="h-4 w-4 text-primary" />}
    </div>
  </>;
  const layout = "flex min-w-0 items-center justify-between gap-2 px-4 py-2.5";
  return <li>{item.href
    ? <Link className={layout + " hover:bg-muted/70 focus-visible:outline-primary"} to={item.href}>{content}</Link>
    : <div className={layout}>{content}</div>}</li>;
}

function accountDeadline(label: string, totals: DueTotals | undefined, href?: string): Deadline[] {
  if (!totals?.total) return [];
  return [{ label, href, value: money.format(totals.valor), detail: `${number.format(totals.total)} título(s) com saldo` }];
}

export function AdministrativeOverviewPage() {
  const { operation: selectedOperation } = useAdminContext();
  const workspaces = useAccessibleWorkspaces();
  const queryClient = useQueryClient();
  const [bucket, setBucket] = useState<DueBucket>("atrasado");
  const finance = useTemPermissaoModulo("faturamento");
  const receivableAccess = useTemPermissaoModulo("contas_receber");
  const payableAccess = useTemPermissaoModulo("contas_pagar");
  const agendaAccess = useTemPermissaoModulo("agenda");
  const ordersAccess = useTemPermissaoModulo("ordens");
  const productsAccess = useTemPermissaoModulo("produtos");
  const cashAccess = useTemPermissaoModulo("caixa");

  const requestedArea = selectedOperation === "all" ? "central" : legacyAreaFromOperation(selectedOperation);
  const area: WorkspaceArea = workspaces.areas[requestedArea] ? requestedArea : "central";

  const ready = workspaces.areas.central;
  const overview = useAdministrativeOverview(area, ready);
  const summary = overview.data;
  const today = summary?.hoje ?? getBusinessMinute(new Date()).slice(0, 10);
  const agenda = useFilteredAgendamentos({ inicio: today, fim: offsetOverviewDate(today, 7) }, { enabled: ready && agendaAccess, area });
  const receipts = useContasReceberUnificado({
    area, enabled: ready && (finance || receivableAccess), page: 1, pageSize: 1,
    search: "", origem: "todos", status: "todos",
  });
  const cash = useCaixaAberto(cashAccess && ready);
  const overdue = summary?.agenda_atrasada;
  const dateRange = overviewDateRange(today, bucket);
  const upcomingAgenda = !agenda.isError && agenda.data
    ? agenda.data.filter(item => item.status !== "realizado" && item.status !== "cancelado"
      && (bucket === "hoje" ? item.data === today : item.data > today))
    : null;
  const collections = bucket === "atrasado" ? overdue?.coletas : upcomingAgenda?.filter(item => item.tipo === "retirada").length;
  const deliveries = bucket === "atrasado" ? overdue?.entregas : upcomingAgenda?.filter(item => item.tipo === "entrega").length;
  const agendaTotal = (collections ?? 0) + (deliveries ?? 0);
  const financialSummary = !receipts.isError ? receipts.data?.summary : undefined;
  const operation = !overview.isError ? summary?.ordens : null;
  const deliveryOrders = bucket === "hoje" ? operation?.delivery_hoje : operation?.delivery_proximo;

  const deadlines: Deadline[] = [
    ...(ordersAccess && bucket === "atrasado" && operation?.atrasados ? [{
      label: "ROLs com prazo vencido", value: number.format(operation.atrasados),
      detail: "Pedidos pendentes de retirada ou entrega, incluindo Delivery.",
      href: overviewLink("/admin/operacoes/ordens", area, { prazo_ate: dateRange.end }),
    }] : []),
    ...(agendaTotal > 0 && !(bucket === "atrasado" && overview.isError) ? [{
      label: "Agenda de coletas e entregas", value: number.format(agendaTotal),
      detail: `${number.format(collections ?? 0)} coleta(s) · ${number.format(deliveries ?? 0)} entrega(s)`,
      href: overviewLink("/admin/operacoes/agenda", area, {
        inicio: bucket === "atrasado" ? overdue?.inicio ?? undefined : dateRange.start,
        fim: dateRange.end, pendentes: "1",
      }),
    }] : []),
    ...(ordersAccess && bucket !== "atrasado" && deliveryOrders ? [{
      label: "ROLs Delivery agendados", value: number.format(deliveryOrders),
      detail: "Entregas pendentes com data prevista.",
      href: overviewLink("/admin/operacoes/ordens", area, {
        prazo_de: dateRange.start, prazo_ate: dateRange.end, modalidade: "entrega",
      }),
    }] : []),
    ...accountDeadline("Contas a receber", financialSummary?.prazos?.[bucket], receivableAccess
      ? overviewLink("/admin/financeiro/contas-receber", area, {
        receber_situacao: "aberto", receber_inicio: dateRange.start, receber_fim: dateRange.end,
      }) : undefined),
    ...accountDeadline("Contas a pagar da empresa", overview.isError ? undefined : summary?.contas_pagar?.[bucket], payableAccess
      ? overviewLink("/admin/financeiro/contas-pagar", area, {
        pagar_situacao: "aberto", pagar_inicio: dateRange.start, pagar_fim: dateRange.end,
      }) : undefined),
  ];

  const daily: Metric[] = overview.isError || !summary ? [] : [
    ...(operation ? [
      { label: "ROLs abertos hoje", value: number.format(operation.abertos_hoje) },
      { label: "ROLs prontos", value: number.format(operation.prontos_retirada + operation.prontos_entrega),
        detail: `${number.format(operation.prontos_retirada)} para retirada · ${number.format(operation.prontos_entrega)} para entrega` },
    ] : []),
    ...(summary.pecas_em_producao !== null ? [{ label: "Peças em produção", value: number.format(summary.pecas_em_producao),
      detail: "Itens medidos por peso ou área contam uma peça por linha." }] : []),
    ...(summary.recebido_hoje !== null ? [{ label: "Recebido hoje", value: money.format(summary.recebido_hoje),
      detail: "Recebimentos confirmados, descontados os estornos." }] : []),
  ];

  const financial: Metric[] = [
    ...(financialSummary ? [{ label: "Saldo a receber", outstanding: financialSummary.valor_aberto > 0, value: money.format(financialSummary.valor_aberto) }] : []),
    ...(!overview.isError && summary?.faturado_mes != null ? [{
      label: "Faturamento do mês", value: money.format(summary.faturado_mes), detail: "Faturas fechadas no mês atual.",
    }] : []),
    ...(!overview.isError && summary?.contas_pagar ? [{
      label: "Saldo a pagar da empresa", value: money.format(summary.contas_pagar.saldo),
    }] : []),
  ];
  const failed = [
    ...(workspaces.isError ? ["permissões"] : []),
    ...(overview.isError ? ["resumo do dia e contas a pagar"] : []),
    ...(agenda.isError ? ["agenda"] : []),
    ...(receipts.isError || (financialSummary && !financialSummary.prazos) ? ["vencimentos a receber"] : []),
  ];
  const loading = workspaces.isLoading || overview.isLoading || agenda.isLoading || receipts.isLoading;
  const refreshing = overview.isFetching || agenda.isFetching || receipts.isFetching || cash.isFetching;
  const empty = loading ? "Carregando indicadores…" : failed.length > 0
    ? "Os dados deste resumo estão indisponíveis." : "Nenhum indicador disponível para este perfil.";
  const showDeadlines = ordersAccess || agendaAccess || finance || receivableAccess || payableAccess;

  return <AppLayout>
    <div className="page-shell !space-y-4 admin-overview">
      <header data-admin-page-header className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
        <div>
          <h1 className="page-title">Visão geral</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            <time dateTime={today}>{format(parseISO(today), "EEEE, dd 'de' MMMM", { locale: ptBR })}</time>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" className="gap-2"
            disabled={refreshing} onClick={() => void invalidateDashboardQueries(queryClient)}>
            <RefreshCw aria-hidden="true" className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} /> Atualizar
          </Button>
        </div>
      </header>

      {failed.length > 0 && <p role="alert" className="rounded-lg border border-destructive/40 bg-card p-3 text-sm text-destructive">
        Algumas informações estão indisponíveis ({failed.join(", ")}). Use Atualizar para tentar novamente.
      </p>}

      {ready && <>
        <div className="overview-summaries">
          <Summary title="Resumo do dia" icon={Factory} metrics={daily} empty={empty} />
          <Summary title="Resumo financeiro" icon={Banknote} metrics={financial} empty={empty} />
        </div>
        <OverviewPriorityAlerts showCash={cashAccess} showStock={productsAccess} showBilling={finance && workspaces.areas.industrial && area !== "residencial"}
          openCash={cash.data} cashLoading={cash.isLoading} cashFailed={cash.isError} />
        {showDeadlines && <section aria-labelledby="overview-deadlines" className="overview-summary">
          <h2 id="overview-deadlines" className="flex items-center gap-2 text-base font-semibold">
            <CalendarDays aria-hidden="true" className="h-5 w-5 text-primary" /> Prazos e agenda
          </h2>
          <Tabs value={bucket} onValueChange={value => setBucket(value as DueBucket)}>
            <TabsList aria-label="Prazo dos avisos" className="m-3 h-auto flex-wrap justify-start border-0 bg-transparent p-0">
              {periods.map(period => <TabsTrigger key={period.value} value={period.value} className="text-xs sm:text-sm">{period.label}</TabsTrigger>)}
            </TabsList>
            <TabsContent value={bucket} className="mt-0">
              {deadlines.length > 0 ? <ul className="divide-y divide-border border-t">{deadlines.map(item => <DeadlineRow key={item.label} item={item} />)}</ul>
                : <p className="border-t p-4 text-sm text-muted-foreground">
                  {loading ? "Consultando pendências…" : failed.length ? "Nenhuma pendência nas fontes disponíveis." : "Nenhuma pendência para este prazo."}
                </p>}
            </TabsContent>
          </Tabs>
        </section>}

      </>}
      {!ready && workspaces.isLoading && <p role="status" className="text-sm text-muted-foreground">Carregando os acessos da empresa…</p>}
    </div>
  </AppLayout>;
}
