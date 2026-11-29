import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCashCustomerReport, cashMethodLabel, type CashCustomerMovement } from "../src/lib/cashCustomerReport.ts";

const sample = [
  { dia: "2026-11-24", evento: "recebimento", metodo: "DINHEIRO", cliente_id: "1", cliente: "Cliente", centavos: 3015 },
  { dia: "2026-11-24", evento: "recebimento", metodo: "CREDITO_VISA", cliente_id: "1", cliente: "Cliente", centavos: 1100 },
  { dia: "2026-11-25", evento: "estorno", metodo: "CREDITO_VISA", cliente_id: "1", cliente: "Cliente", centavos: 100 },
  { dia: "2026-11-25", evento: "recebimento", metodo: "PIX_MAQUINA", cliente_id: "2", cliente: "Cliente", centavos: 2000 },
  { dia: "2026-11-25", evento: "suprimento", metodo: "DINHEIRO", cliente_id: null, cliente: null, centavos: 1500 },
  { dia: "2026-11-25", evento: "sangria", metodo: "DINHEIRO", cliente_id: null, cliente: null, centavos: 1850 },
] satisfies CashCustomerMovement[];

test("soma as formas do caixa em centavos, inclui estornos e preserva clientes homônimos", () => {
  const report = buildCashCustomerReport(sample, { porData: false, incluirAjustes: false });
  assert.equal(report.matrix.length, 2);
  assert.equal(report.totals.total, 6015);
  assert.equal(report.methodTotals.CREDITO_VISA, 1000);
  assert.deepEqual(report.totals, { recebimento: 6115, estorno: 100, suprimento: 0, sangria: 0, total: 6015 });
  assert.equal(report.details.reduce((sum, row) => sum + row.total, 0), report.totals.total);
  assert.equal(cashMethodLabel("PIX"), "Pix");
});

test("agrupa por data e lança suprimento e sangria em linhas próprias", () => {
  const report = buildCashCustomerReport(sample, { porData: true, incluirAjustes: true });
  assert.equal(report.matrix.length, 5);
  assert.equal(report.totals.total, 5665);
  assert.equal(report.matrix.find(row => row.cliente === "Sangrias")?.total, -1850);
  assert.equal(report.matrix.find(row => row.cliente === "Suprimentos")?.total, 1500);
  assert.equal(Object.values(report.methodTotals).reduce((sum, value) => sum + value, 0), report.totals.total);
});
