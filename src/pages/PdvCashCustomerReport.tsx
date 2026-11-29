import { AppLayout } from "@/components/layout/AppLayout";
import { PageHeader } from "@/components/layout/PageHeader";
import { CashCustomerReport } from "@/components/relatorios/CashCustomerReport";

export default function PdvCashCustomerReport() {
  return <AppLayout title="Caixa por cliente">
    <div className="page-shell space-y-4">
      <PageHeader eyebrow="Relatórios" title="Caixa por cliente e forma de pagamento"
        description="Consulte os recebimentos da operação no período escolhido." />
      <CashCustomerReport />
    </div>
  </AppLayout>;
}
