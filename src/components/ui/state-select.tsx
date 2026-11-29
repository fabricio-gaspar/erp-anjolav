import type { SelectHTMLAttributes } from "react";
import { IBGE_STATES } from "@/lib/ibgeStates";
import { cn } from "@/lib/utils";

type StateSelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "value"> & {
  value: string;
  onValueChange: (value: string) => void;
};

export function StateSelect({ value, onValueChange, className, ...props }: StateSelectProps) {
  const currentValue = value.trim().toUpperCase();
  const hasLegacyValue = currentValue && !IBGE_STATES.some((state) => state.value === currentValue);

  return (
    <select
      {...props}
      value={currentValue}
      onChange={(event) => onValueChange(event.target.value)}
      className={cn("flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm", className)}
    >
      <option value="">Selecione a UF</option>
      {hasLegacyValue && <option value={currentValue}>{currentValue} (valor anterior)</option>}
      {IBGE_STATES.map((state) => <option key={state.value} value={state.value}>{state.value} — {state.label}</option>)}
    </select>
  );
}
