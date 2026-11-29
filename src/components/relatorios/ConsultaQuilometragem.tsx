import { lazy, Suspense } from "react";
import { usePermissaoModulo } from "@/hooks/usePermissoesUsuario";

const RelatorioKilometragem = lazy(() => import("@/pages/RelatorioKilometragem"));

export function ConsultaQuilometragem() {
  const permission = usePermissaoModulo("relatorios");
  if (permission.isLoading || !permission.allowed) return null;
  return <Suspense fallback={<p className="p-5 text-sm">Carregando relatório…</p>}><RelatorioKilometragem embedded /></Suspense>;
}
