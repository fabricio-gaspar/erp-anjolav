import { forwardRef } from "react";
import { Input } from "@/components/ui/input";

export const PdvCustomerSearchField = forwardRef<HTMLInputElement, {
  value: string;
  onValueChange: (value: string) => void;
  onFocus?: () => void;
  id?: string;
}>(function PdvCustomerSearchField({ value, onValueChange, onFocus, id }, ref) {
  return <Input
    aria-label="Buscar cliente por nome, telefone ou CPF"
    id={id}
    ref={ref}
    placeholder="Buscar por nome, telefone ou CPF..."
    value={value}
    onChange={(event) => onValueChange(event.target.value)}
    onFocus={onFocus}
    skipUppercase
    className="pl-10 text-sm"
  />;
});
