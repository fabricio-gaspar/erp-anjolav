import { useAuth } from "@/contexts/AuthContext";
import { useQuery } from "@tanstack/react-query";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { clientCatalogQuery } from "@/lib/clientCatalogQuery";

export const useFilteredClientes = () => {
  const { activeArea } = useWorkspace();
  const { activeTenant, session } = useAuth();

  return useQuery({
    ...clientCatalogQuery(session?.user.id, activeTenant?.id, activeArea),
    enabled: Boolean(session?.user.id && activeTenant?.id),
  });
};
