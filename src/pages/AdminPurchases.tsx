import { AppLayout } from "@/components/layout/AppLayout";
import { PageHeader } from "@/components/layout/PageHeader";
import { ComprasWorkspace } from "@/components/estoque/ComprasWorkspace";

export default function AdminPurchases() {
  return (
    <AppLayout title="Compras">
      <div className="page-shell space-y-4">
        <PageHeader eyebrow="Suprimentos" title="Compras"
          description="Acompanhe os pedidos da empresa, do rascunho ao recebimento ou à devolução." />
        <ComprasWorkspace />
      </div>
    </AppLayout>
  );
}
