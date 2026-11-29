import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import type { WorkspaceArea as AppWorkspaceArea } from "@/lib/appRoutes";
import { parseOperationFilter, legacyAreaFromOperation } from "@/lib/operations";

export type WorkspaceArea = AppWorkspaceArea;

const WorkspaceContext = createContext<{ activeArea: WorkspaceArea } | undefined>(undefined);

function getAreaFromLocation(path: string, search: string): WorkspaceArea {
  if (path.startsWith("/industrial") || path.startsWith("/pdv/industrial") || path.startsWith("/pdv/painel/industrial")) return "industrial";
  if (path.startsWith("/residencial") || path.startsWith("/pdv/residencial") || path.startsWith("/pdv/domestico") || path.startsWith("/pdv/painel/domestico")) return "residencial";
  if (path === "/pdv" || path === "/pdv/painel" || path.startsWith("/admin")) {
    const operation = parseOperationFilter(new URLSearchParams(search).get("operacao"));
    if (operation !== "all") return legacyAreaFromOperation(operation);
  }
  return "central";
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation();
  const activeArea = getAreaFromLocation(pathname, search);

  useEffect(() => {
    document.documentElement.setAttribute("data-workspace", activeArea);
  }, [activeArea]);

  return <WorkspaceContext.Provider value={{ activeArea }}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error("useWorkspace must be used within a WorkspaceProvider");
  return context;
}
