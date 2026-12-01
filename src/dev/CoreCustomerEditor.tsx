import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CoreLegacyAuthBridge } from "@/contexts/AuthContext";
import { WorkspaceProvider } from "@/contexts/WorkspaceContext";
import CoreClientesERP from "@/components/clientes/CoreClientesERP";
import { Toaster } from "@/components/ui/sonner";

// Mount only the existing customer forms inside the core session. Never mount
// the legacy application or synthesize a Supabase session in this route.
export default function CoreCustomerEditor() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }));
  return <QueryClientProvider client={client}><CoreLegacyAuthBridge><WorkspaceProvider>
    <CoreClientesERP /><Toaster />
  </WorkspaceProvider></CoreLegacyAuthBridge></QueryClientProvider>;
}
