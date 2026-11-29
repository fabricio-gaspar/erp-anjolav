import { ListaDoDiaModal } from "@/components/caixa/ListaDoDiaModal";
import { usePermissaoModulo } from "@/hooks/usePermissoesUsuario";

export function ConsultaListaDia({ showDirectory }: { showDirectory: boolean }) {
  const permission = usePermissaoModulo(["agenda", "ordens"]);
  if (permission.isLoading || !permission.allowed) return null;
  return <ListaDoDiaModal open showDirectory={showDirectory} onOpenChange={() => undefined} embedded />;
}
