export type CashCustomerEvent = "recebimento" | "estorno" | "suprimento" | "sangria";

export interface CashCustomerMovement {
  dia: string;
  evento: CashCustomerEvent;
  metodo: string;
  cliente_id: string | null;
  cliente: string | null;
  centavos: number;
}

interface Amounts {
  recebimento: number;
  estorno: number;
  suprimento: number;
  sangria: number;
  total: number;
}

interface CashDetailRow extends Amounts {
  dia: string;
  cliente: string;
  metodo: string;
}

interface CashMatrixRow {
  dia: string;
  cliente: string;
  valores: Record<string, number>;
  total: number;
}

const eventLabel: Partial<Record<CashCustomerEvent, string>> = {
  suprimento: "Suprimentos",
  sangria: "Sangrias",
};

const methods: Record<string, string> = {
  CREDITO_VISA: "Crédito Visa",
  CREDITO_MASTERCARD: "Crédito Mastercard",
  DEBITO_MASTERCARD: "Débito Mastercard",
  DEBITO_VISA: "Débito Visa",
  CREDITO: "Cartão de crédito",
  DEBITO: "Cartão de débito",
  DINHEIRO: "Dinheiro",
  TRANSFERENCIA: "Transferência / conta corrente",
  PIX_MAQUINA: "Pix link / maquininha",
  PIX_QRCODE: "Pix QR Code",
  PIX: "Pix",
  BOLETO: "Boleto",
  CREDITO_ELO: "Crédito Elo",
  DEBITO_ELO: "Débito Elo",
  CREDITO_AMEX: "Crédito Amex",
  DEBITO_AMEX: "Débito Amex",
  CREDITO_HIPERCARD: "Crédito Hipercard",
  DEBITO_HIPERCARD: "Débito Hipercard",
  OUTRO: "Outros",
  OUTROS: "Outros",
};

export function cashMethodLabel(method: string) {
  return methods[method] ?? method.replace(/_/g, " ").toLocaleLowerCase("pt-BR").replace(/^./, letter => letter.toUpperCase());
}

const methodOrder = Object.keys(methods);
const sorter = new Intl.Collator("pt-BR");
const rank = (value: string) => methodOrder.includes(value) ? methodOrder.indexOf(value) : methodOrder.length;
const emptyAmounts = (): Amounts => ({ recebimento: 0, estorno: 0, suprimento: 0, sangria: 0, total: 0 });

export function buildCashCustomerReport(
  movements: readonly CashCustomerMovement[],
  options: { porData: boolean; incluirAjustes: boolean },
) {
  const matrix = new Map<string, CashMatrixRow>();
  const details = new Map<string, CashDetailRow>();
  const columns = new Set<string>();
  const methodTotals: Record<string, number> = {};
  const totals = emptyAmounts();

  for (const movement of movements) {
    const event = movement.evento;
    const adjustmentLabel = eventLabel[event];
    if (adjustmentLabel && !options.incluirAjustes) continue;

    const day = options.porData ? movement.dia : "";
    const client = adjustmentLabel ?? (movement.cliente || "Cliente não identificado");
    const clientKey = adjustmentLabel ?? movement.cliente_id;
    const method = movement.metodo === "OUTRO" ? "OUTROS" : movement.metodo;
    const key = JSON.stringify([day, clientKey]);
    const detailKey = JSON.stringify([key, method]);
    const amount = movement.centavos;
    const net = event === "estorno" || event === "sangria" ? -amount : amount;
    const detail = details.get(detailKey) ?? { dia: day, cliente: client, metodo: method, ...emptyAmounts() };
    detail[event] += amount;
    detail.total += net;
    details.set(detailKey, detail);

    const matrixRow = matrix.get(key) ?? { dia: day, cliente: client, valores: {}, total: 0 };
    matrixRow.valores[method] = (matrixRow.valores[method] ?? 0) + net;
    matrixRow.total += net;
    matrix.set(key, matrixRow);

    columns.add(method);
    methodTotals[method] = (methodTotals[method] ?? 0) + net;
    totals[event] += amount;
    totals.total += net;
  }

  const compare = (a: CashMatrixRow | CashDetailRow, b: CashMatrixRow | CashDetailRow) =>
    sorter.compare(a.dia, b.dia) || sorter.compare(a.cliente, b.cliente);

  return {
    matrix: [...matrix.values()].sort(compare),
    details: [...details.values()].sort((a, b) => compare(a, b) || sorter.compare(cashMethodLabel(a.metodo), cashMethodLabel(b.metodo))),
    methods: [...columns].sort((a, b) => rank(a) - rank(b) || sorter.compare(cashMethodLabel(a), cashMethodLabel(b))),
    methodTotals,
    totals,
  };
}
