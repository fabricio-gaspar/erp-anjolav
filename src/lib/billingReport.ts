import { escapeHtml } from "./safePrint.ts";

export const BILLING_REPORT_LABELS = {
  detalhado: "Relatório Detalhado",
  mapa_pecas: "Mapa de Peças",
  mapa_mensal: "Mapa Mensal",
} as const;
export type BillingReportModel = keyof typeof BILLING_REPORT_LABELS;

export function billingReportLabel(model: string | null | undefined): string | null {
  if (!model) return BILLING_REPORT_LABELS.detalhado;
  if (model === "mapa") return "Mapa de Peças"; // Existing consolidated reports.
  return Object.prototype.hasOwnProperty.call(BILLING_REPORT_LABELS, model) ? BILLING_REPORT_LABELS[model as BillingReportModel] : null;
}

export interface BillingReportItem {
  numero_rol?: string;
  data_rol?: string;
  produto: string;
  quantidade: number;
  unidade: string;
  valor_unitario: number;
  valor_total: number;
}

function reportDate(value?: string) {
  return value ? value.slice(0, 10).split("-").reverse().join("/") : "—";
}

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function billingReportTable(model: string | null, items: BillingReportItem[]) {
  const headers = ["ROL", "Data do ROL", "Peça ou serviço", "Quantidade", "Unidade", "Valor unitário", "Subtotal"];
  if (model !== "mapa_mensal" && model !== "mapa") {
    // The piece map keeps each ROL and its entry date visible.
    const rows = items.map(item => [
      item.numero_rol || "—", reportDate(item.data_rol), item.produto, Number(item.quantidade), item.unidade,
      Number(item.valor_unitario), Number(item.valor_total),
    ]);
    return { headers, rows };
  }

  const dates = [...new Set(items.map(item => item.data_rol?.slice(0, 10) || ""))].sort();
  const groups = new Map<string, { item: BillingReportItem; quantities: Map<string, number>; quantity: number; cents: number }>();
  for (const item of items) {
    const key = JSON.stringify([item.produto, item.unidade, Number(item.valor_unitario)]);
    const group = groups.get(key) ?? { item, quantities: new Map<string, number>(), quantity: 0, cents: 0 };
    const day = item.data_rol?.slice(0, 10) || "";
    const quantity = Number(item.quantidade);
    group.quantities.set(day, (group.quantities.get(day) ?? 0) + quantity);
    group.quantity += quantity;
    group.cents += Math.round(Number(item.valor_total) * 100);
    groups.set(key, group);
  }
  const monthly = model === "mapa_mensal";
  const rows = [...groups.values()].sort((a, b) => a.item.produto.localeCompare(b.item.produto, "pt-BR")).map(group => [
    ...(monthly ? [group.item.produto, ...dates.map(day => group.quantities.get(day) ?? 0)] : ["—", "—", group.item.produto]),
    group.quantity, group.item.unidade, Number(group.item.valor_unitario), group.cents / 100,
  ]);
  return { headers: monthly ? ["Peça ou serviço", ...dates.map(reportDate), ...headers.slice(3)] : headers, rows };
}

export type BillingReportTable = ReturnType<typeof billingReportTable>;

export function billingReportCells(table: BillingReportTable, row: (string | number)[], csv = false) {
  // Unit price and subtotal are the last two columns in each model.
  return row.map((value, index) => {
    if (index < table.headers.length - 2) return String(value);
    return csv ? Number(value).toFixed(2) : money.format(Number(value));
  });
}

export function billingReportTableHtml(table: BillingReportTable) {
  const header = table.headers.map(cell => `<th>${escapeHtml(cell)}</th>`).join("");
  const body = table.rows.map(row => `<tr>${billingReportCells(table, row).map(cell => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("");
  return `<table><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table>`;
}
