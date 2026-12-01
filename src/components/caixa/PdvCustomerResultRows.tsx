import type { CustomerSearchItem } from "@/lib/coreCustomerClient";

/** The PDV's customer rows; selection is unavailable in read-only contexts. */
export function PdvCustomerResultRows({ clients, onSelect }: {
  clients: CustomerSearchItem[];
  onSelect?: (id: string) => void;
}) {
  return <>{clients.map((cliente) => (
    <button key={cliente.id} type="button" disabled={!onSelect} onClick={() => onSelect?.(cliente.id)}>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{cliente.nome_fantasia || cliente.razao_social}</span>
        <span className="block truncate text-[11px] text-muted-foreground">{cliente.cpf_cnpj || "Sem documento"} · {cliente.telefone || "Sem telefone"}</span>
      </span>
    </button>
  ))}</>;
}
