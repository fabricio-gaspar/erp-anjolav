import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";

/** Search field shared with the existing ERP customer directory. */
export function ClienteDirectorySearch({ value, onValueChange }: { value: string; onValueChange: (value: string) => void }) {
  return <div className="relative min-w-0 flex-1">
    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
    <Input
      placeholder="Nome, CPF/CNPJ ou telefone..."
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
      className="h-10 bg-background pl-9"
      aria-label="Pesquisar clientes por nome, CPF, CNPJ ou telefone"
    />
  </div>;
}
