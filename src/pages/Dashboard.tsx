import { useLocation } from "react-router-dom";
import { AdministrativeOverviewPage } from "@/components/dashboard/AdministrativeOverviewPage";
import { OperationalDashboard } from "@/components/operational/OperationalDashboard";
import { useWorkspace } from "@/contexts/WorkspaceContext";

export default function Dashboard() {
  const { pathname } = useLocation();
  const { activeArea } = useWorkspace();
  const administrativeRoute = pathname.startsWith("/admin/") || pathname === "/admin"
    || pathname.startsWith("/central/") || pathname === "/central";

  return administrativeRoute || activeArea === "central"
    ? <AdministrativeOverviewPage />
    : <OperationalDashboard />;
}
