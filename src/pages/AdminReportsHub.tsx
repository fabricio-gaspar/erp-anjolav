import { AppLayout } from "@/components/layout/AppLayout";
import { PageHeader } from "@/components/layout/PageHeader";
import { CentralReportSelector } from "@/components/relatorios/CentralReportSelector";

export default function AdminReportsHub() {
  return (
    <AppLayout title="Relatórios">
      <div className="page-shell">
        <PageHeader
          eyebrow="Consultas gerenciais"
          title="Relatórios"
          description="Escolha uma consulta para abrir seus filtros e opções de exportação."
        />
        <CentralReportSelector administrative />
      </div>
    </AppLayout>
  );
}
