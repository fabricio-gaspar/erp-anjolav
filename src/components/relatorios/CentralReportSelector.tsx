import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { ListFilter } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import "@/styles/report-center.css";
import { Label } from "@/components/ui/label";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissaoModulo } from "@/hooks/usePermissoesUsuario";
import { canSeeCompanyReport } from "@/lib/companyReportAccess";
import { ConsultaAuditoria } from "@/components/relatorios/ConsultaAuditoria";
import { ConsultaCaixa } from "@/components/relatorios/ConsultaCaixa";
import { ConsultaClientes } from "@/components/relatorios/ConsultaClientes";
import { ConsultaCompras } from "@/components/relatorios/ConsultaCompras";
import { ConsultaContas } from "@/components/relatorios/ConsultaContas";
import { ConsultaEstoque } from "@/components/relatorios/ConsultaEstoque";
import { ConsultaFaturamento } from "@/components/relatorios/ConsultaFaturamento";
import { ConsultaListaDia } from "@/components/relatorios/ConsultaListaDia";
import { ConsultaMovimentosEstoque } from "@/components/relatorios/ConsultaMovimentosEstoque";
import { ConsultaProdutos } from "@/components/relatorios/ConsultaProdutos";
import { ConsultaQuilometragem } from "@/components/relatorios/ConsultaQuilometragem";
import { ConsultaResultadoMensal } from "@/components/relatorios/ConsultaResultadoMensal";
import { ConsultaRols, type RolsReportKind } from "@/components/relatorios/ConsultaRols";

const CashCustomerReport = lazy(() => import("./CashCustomerReport").then(module => ({ default: module.CashCustomerReport })));

const groups = ["Atendimento", "Delivery", "Estoque e compras", "Financeiro", "Administração"] as const;

type ReportOption = {
  group: typeof groups[number];
  value: string;
  label: string;
  allowed: boolean;
  render: () => ReactNode;
};

export function CentralReportSelector({ administrative = false }: { administrative?: boolean } = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { activeArea } = useWorkspace();
  const { activeTenant, security, session } = useAuth();
  const orders = usePermissaoModulo("ordens");
  const agenda = usePermissaoModulo("agenda");
  const clients = usePermissaoModulo("clientes");
  const products = usePermissaoModulo("produtos");
  const productSales = usePermissaoModulo(["relatorios", "caixa", "faturamento"]);
  const cash = usePermissaoModulo(["caixa", "faturamento"]);
  const billing = usePermissaoModulo("faturamento");
  const receivables = usePermissaoModulo("contas_receber");
  const payables = usePermissaoModulo("contas_pagar");
  const mileage = usePermissaoModulo("relatorios");
  const companyReport = canSeeCompanyReport(activeTenant, security);
  const [selected, setSelected] = useState("lista-dia");
  const dailyReportAllowed = agenda.allowed || orders.allowed;

  const options: ReportOption[] = [
    {
      group: "Atendimento", value: "lista-dia", label: administrative ? "ROLs e lista do dia" : dailyReportAllowed ? "Lista do dia e ROLs" : "Cadastros de clientes",
      allowed: dailyReportAllowed || (!administrative && clients.allowed),
      render: () => dailyReportAllowed
        ? <ConsultaListaDia showDirectory={!administrative && clients.allowed} />
        : <ConsultaClientes />,
    },
    { group: "Atendimento", value: "clientes", label: "Cadastros de clientes", allowed: administrative && clients.allowed, render: () => <ConsultaClientes /> },
    { group: "Delivery", value: "taxas", label: "Taxas de delivery e KM cobrado", allowed: orders.allowed, render: () => <ConsultaRols selectedKind="taxas" /> },
    { group: "Atendimento", value: "produtos", label: "Produtos e serviços lançados", allowed: productSales.allowed, render: () => <ConsultaProdutos /> },
    { group: "Estoque e compras", value: "estoque", label: "Estoque", allowed: products.allowed, render: () => <ConsultaEstoque /> },
    { group: "Estoque e compras", value: "movimentos-estoque", label: "Movimentações de estoque", allowed: products.allowed, render: () => <ConsultaMovimentosEstoque /> },
    { group: "Estoque e compras", value: "compras", label: "Compras da empresa", allowed: products.allowed, render: () => <ConsultaCompras /> },
    { group: "Financeiro", value: "caixa", label: "Caixa e recebimentos", allowed: cash.allowed, render: () => <ConsultaCaixa /> },
    { group: "Financeiro", value: "caixa-por-cliente", label: "Caixa por cliente e forma de pagamento",
      allowed: cash.allowed || mileage.allowed,
      render: () => <Suspense fallback={<p role="status">Carregando consulta…</p>}><CashCustomerReport /></Suspense> },
    { group: "Financeiro", value: "faturamento", label: "Clientes a faturar", allowed: billing.allowed, render: () => <ConsultaFaturamento /> },
    { group: "Financeiro", value: "contas", label: "Contas a pagar e receber", allowed: !administrative && (receivables.allowed || payables.allowed), render: () => <ConsultaContas /> },
    { group: "Financeiro", value: "contas-receber", label: "Contas a receber", allowed: administrative && receivables.allowed, render: () => <ConsultaContas mode="receber" /> },
    { group: "Financeiro", value: "contas-pagar", label: "Contas a pagar", allowed: administrative && payables.allowed, render: () => <ConsultaContas mode="pagar" /> },
    { group: "Financeiro", value: "resultado-mensal", label: "Resultado mensal", allowed: companyReport, render: () => <ConsultaResultadoMensal /> },
    { group: "Delivery", value: "quilometragem", label: "Quilometragem percorrida", allowed: mileage.allowed, render: () => <ConsultaQuilometragem /> },
    { group: "Administração", value: "auditoria", label: "Auditoria da empresa", allowed: companyReport, render: () => <ConsultaAuditoria /> },
  ];
  const visibleOptions = options.filter(option => option.allowed);
  const permissionsLoading = [orders, agenda, clients, products, productSales, cash, billing, receivables, payables, mileage].some(permission => permission.isLoading);
  const requestedReport = searchParams.get("consulta");
  const effectiveSelection = administrative
    ? visibleOptions.find(option => option.value === requestedReport)?.value ?? ""
    : visibleOptions.some(option => option.value === selected) ? selected : visibleOptions[0]?.value ?? "";

  useEffect(() => {
    if (!administrative && !permissionsLoading && selected !== effectiveSelection) setSelected(effectiveSelection);
  }, [administrative, permissionsLoading, selected, effectiveSelection]);

  const activeOption = visibleOptions.find(option => option.value === effectiveSelection);

  const availableGroups = groups.filter(group => visibleOptions.some(option => option.group === group));
  const groupOptions = visibleOptions.filter(option => option.group === activeOption?.group);
  const disabled = permissionsLoading || !activeOption;

  const changeReport = (value: string) => setSearchParams(current => {
    const next = new URLSearchParams(current);
    if (value) next.set("consulta", value);
    else next.delete("consulta");
    return next;
  });

  return (
    <div className="report-center">
      {administrative ? (
        <div className="report-center__panel">
          <div className="report-center__field max-w-xl">
            <Label htmlFor="admin-report-type">O que consultar</Label>
            <select id="admin-report-type" className="border bg-background" value={effectiveSelection}
              disabled={permissionsLoading || !visibleOptions.length} onChange={event => changeReport(event.target.value)}>
              <option value="">Selecione um relatório</option>
              {availableGroups.map(group => (
                <optgroup key={group} label={group === "Estoque e compras" ? "Suprimentos" : group}>
                  {visibleOptions.filter(option => option.group === group)
                    .map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
        </div>
      ) : (
        <section aria-labelledby="report-choice" className="report-center__picker">
          <h2 id="report-choice" className="flex items-center gap-2 text-base font-semibold">
            <ListFilter className="h-5 w-5 text-primary" aria-hidden="true" />Escolher relatório
          </h2>
          <div className="report-center__field">
            <Label htmlFor="central-report-group">Assunto</Label>
            <select
              id="central-report-group"
              value={activeOption?.group ?? ""}
              disabled={disabled}
              onChange={event => {
                const first = visibleOptions.find(option => option.group === event.target.value);
                if (first) setSelected(first.value);
              }}
            >
              {availableGroups.map(group => <option key={group}>{group}</option>)}
            </select>
          </div>
          <div className="report-center__field">
            <Label htmlFor="central-report-type">O que consultar</Label>
            <select
              id="central-report-type"
              value={effectiveSelection}
              disabled={disabled}
              onChange={event => setSelected(event.target.value)}
            >
              {groupOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
        </section>
      )}
      {permissionsLoading ? (
        <p role="status" className="report-center__panel text-sm text-muted-foreground">Carregando relatórios disponíveis…</p>
      ) : activeOption ? (
        <section
          key={[session?.user.id, activeTenant?.id, activeArea, activeOption.value].join("/")}
          aria-label={activeOption.label}
          className="report-center__panel"
        >
          {activeOption.render()}
        </section>
      ) : visibleOptions.length === 0 ? (
        <p className="report-center__panel text-sm text-muted-foreground">Nenhum relatório está disponível para este perfil.</p>
      ) : administrative && requestedReport ? (
        <p role="status" className="report-center__panel text-sm text-muted-foreground">Esta consulta está indisponível para este perfil. Escolha um dos relatórios disponíveis.</p>
      ) : null}
    </div>
  );
}

export type { RolsReportKind };
