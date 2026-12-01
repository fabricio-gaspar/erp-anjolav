import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CatalogItem } from "@/lib/corePdvClient";

export type PdvCartRow = {
  product: CatalogItem;
  quantity: number;
  color: string;
  brand: string;
  damage: string;
  position: string;
  notes: string;
};

export function newCartRow(product: CatalogItem): PdvCartRow {
  return { product, quantity: 1, color: "", brand: "", damage: "", position: "", notes: "" };
}

export function CorePdvCartItem({ row, onChange, onRemove, disabled }: {
  row: PdvCartRow;
  onChange: (row: PdvCartRow) => void;
  onRemove: () => void;
  disabled: boolean;
}) {
  return <fieldset disabled={disabled} className="space-y-2 rounded border p-3">
    <legend className="px-1 font-medium">{row.product.nome}</legend>
    <div className="flex flex-wrap items-end gap-2">
      <label>Quantidade<Input className="w-28" type="number" min="0.01" max="999" step="0.01" value={row.quantity} onChange={event => onChange({ ...row, quantity: Number(event.target.value) })} required /></label>
      <Button type="button" variant="outline" onClick={onRemove}>Remover item</Button>
    </div>
    <details><summary className="cursor-pointer text-sm">Detalhes do item</summary>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label>Cor<Input maxLength={100} value={row.color} onChange={event => onChange({ ...row, color: event.target.value })} /></label>
        <label>Marca<Input maxLength={100} value={row.brand} onChange={event => onChange({ ...row, brand: event.target.value })} /></label>
        <label>Posição<Input list="pdv-position-suggestions" maxLength={100} value={row.position} onChange={event => onChange({ ...row, position: event.target.value })} /></label>
        <label>Avarias<Input maxLength={1000} value={row.damage} onChange={event => onChange({ ...row, damage: event.target.value })} /></label>
        <label className="sm:col-span-2">Observações<Input maxLength={1000} value={row.notes} onChange={event => onChange({ ...row, notes: event.target.value })} /></label>
      </div>
    </details>
  </fieldset>;
}
