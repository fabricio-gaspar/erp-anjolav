import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CorePdvError } from "@/lib/corePdvClient";
import { CARD_BRANDS, type PdvManualPayment } from "@/lib/pdvPayment";

type Method = PdvManualPayment["method"];
export type PaymentDraft = {
  id: string;
  method: Method;
  amount: string;
  received: string;
  installments: string;
  brand: string;
  nsu: string;
  authorizationCode: string;
};
export const newPaymentDraft = (): PaymentDraft => ({
  id: crypto.randomUUID(), method: "DINHEIRO", amount: "", received: "", installments: "1", brand: "", nsu: "", authorizationCode: "",
});
const field = "block w-full rounded border bg-background p-2 text-sm";
const invalid = (message: string): never => { throw new CorePdvError(message, 400, false); };
const money = (value: string, message: string): number => {
  if (!value.trim()) return invalid(message);
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 9999999.99 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) return invalid(message);
  return amount;
};

export function parsePaymentDrafts(rows: PaymentDraft[]): PdvManualPayment | PdvManualPayment[] {
  if (rows.length < 1 || rows.length > 4) return invalid("Informe de uma a quatro formas de pagamento.");
  if (rows.filter(row => row.method === "PIX").length > 1) return invalid("Informe no máximo um pagamento PIX.");
  const result: PdvManualPayment[] = rows.map((row, index) => {
    const number = index + 1;
    const amount = money(row.amount, `Informe um valor válido para a forma ${number}.`);
    const card = row.method === "CARTAO_CREDITO" || row.method === "CARTAO_DEBITO";
    const installments = row.method === "CARTAO_CREDITO" ? Number(row.installments) : 1;
    if (!Number.isInteger(installments) || installments < 1 || installments > 24) return invalid(`Informe de 1 a 24 parcelas para a forma ${number}.`);
    if (card && !CARD_BRANDS.some(brand => brand.value === row.brand)) return invalid(`Selecione a bandeira da forma ${number}.`);
    if (row.nsu.length > 100 || row.authorizationCode.length > 100 || row.nsu.includes("\0") || row.authorizationCode.includes("\0")) return invalid(`Dados de cartão inválidos na forma ${number}.`);
    const payment: PdvManualPayment = { method: row.method, amount, installments };
    if (row.method === "DINHEIRO") {
      const received = money(row.received, `Informe o valor recebido em dinheiro para a forma ${number}.`);
      if (received < amount) return invalid(`O valor recebido da forma ${number} é menor que o pagamento.`);
      payment.amountReceived = received;
    }
    if (card) {
      payment.brand = row.brand;
      if (row.nsu.trim()) payment.nsu = row.nsu.trim();
      if (row.authorizationCode.trim()) payment.authorizationCode = row.authorizationCode.trim();
    }
    return payment;
  });
  return result.length === 1 ? result[0] : result;
}

export function CorePdvPaymentFields({ rows, onChange, disabled }: {
  rows: PaymentDraft[];
  onChange: (rows: PaymentDraft[]) => void;
  disabled: boolean;
}) {
  function update(id: string, changes: Partial<PaymentDraft>) {
    onChange(rows.map(row => row.id === id ? { ...row, ...changes } : row));
  }
  const amounts = rows.map(row => row.amount.trim() ? Number(row.amount) : NaN);
  const total = amounts.every(value => Number.isFinite(value) && value > 0 && value <= 9999999.99 && Math.abs(value * 100 - Math.round(value * 100)) <= 0.000001)
    ? amounts.reduce((sum, value) => sum + Math.round(value * 100), 0) / 100 : null;
  return <div className="space-y-3 sm:col-span-2">
    {rows.map((row, index) => {
      const card = row.method === "CARTAO_CREDITO" || row.method === "CARTAO_DEBITO";
      return <fieldset key={row.id} disabled={disabled} className="grid gap-2 rounded border p-3 sm:grid-cols-2">
        <legend className="px-1 font-medium">Forma {index + 1}</legend>
        <label>Forma<select className={field} value={row.method} onChange={event => update(row.id, { method: event.target.value as Method })}>
          <option value="DINHEIRO">Dinheiro</option><option value="PIX">PIX confirmado externamente</option><option value="CARTAO_CREDITO">Cartão de crédito</option><option value="CARTAO_DEBITO">Cartão de débito</option>
        </select></label>
        <label>Valor do pagamento<Input type="number" min="0.01" max="9999999.99" step="0.01" value={row.amount} onChange={event => update(row.id, { amount: event.target.value })} required /></label>
        {row.method === "DINHEIRO" && <label>Valor recebido<Input type="number" min="0.01" max="9999999.99" step="0.01" value={row.received} onChange={event => update(row.id, { received: event.target.value })} required /></label>}
        {row.method === "CARTAO_CREDITO" && <label>Parcelas<Input type="number" min="1" max="24" step="1" value={row.installments} onChange={event => update(row.id, { installments: event.target.value })} required /></label>}
        {card && <><label>Bandeira<select className={field} value={row.brand} onChange={event => update(row.id, { brand: event.target.value })} required><option value="">Selecione a bandeira</option>{CARD_BRANDS.map(brand => <option key={brand.value} value={brand.value}>{brand.label}</option>)}</select></label>
          <label>NSU (opcional)<Input maxLength={100} value={row.nsu} onChange={event => update(row.id, { nsu: event.target.value })} /></label>
          <label>Autorização (opcional)<Input maxLength={100} value={row.authorizationCode} onChange={event => update(row.id, { authorizationCode: event.target.value })} /></label></>}
        {rows.length > 1 && <Button type="button" variant="outline" onClick={() => onChange(rows.filter(item => item.id !== row.id))}>Remover forma</Button>}
      </fieldset>;
    })}
    <Button type="button" variant="outline" disabled={disabled || rows.length >= 4} onClick={() => onChange([...rows, newPaymentDraft()])}>Adicionar forma de pagamento</Button>
    {total !== null && <p className="text-sm">Total informado: {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(total)}</p>}
    {rows.length > 1 && <p className="text-sm text-muted-foreground">As formas serão enviadas juntas em uma única solicitação.</p>}
    <p className="text-sm text-muted-foreground">PIX registra apenas pagamento já confirmado no terminal; esta tela não gera cobrança ou QR.</p>
  </div>;
}
