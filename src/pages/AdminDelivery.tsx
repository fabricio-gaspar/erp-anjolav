import { AppLayout } from "@/components/layout/AppLayout";
import { DeliveryWorkspace } from "@/components/delivery/DeliveryWorkspace";

export default function AdminDelivery() {
  return <AppLayout title="Delivery">
    <div className="page-shell">
      <DeliveryWorkspace standalone />
    </div>
  </AppLayout>;
}
