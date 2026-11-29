import assert from "node:assert/strict";
import { test } from "node:test";
import { billingReportLabel, billingReportTable, billingReportTableHtml } from "../src/lib/billingReport.ts";

const first = { numero_rol: "A", data_rol: "2026-11-02", produto: "Lençol", quantidade: 2, unidade: "peça", valor_unitario: 10, valor_total: 20 };
const next = { ...first, numero_rol: "B", data_rol: "2026-11-18", quantidade: 1, valor_total: 10 };

test("billing accepts saved customer report models, legacy map and missing configuration", () => {
  for (const [key, label] of [
    ["detalhado", "Relatório Detalhado"], ["mapa_pecas", "Mapa de Peças"], ["mapa_mensal", "Mapa Mensal"],
    ["mapa", "Mapa de Peças"], [null, "Relatório Detalhado"], ["", "Relatório Detalhado"],
    ["invalido", null], ["constructor", null],
  ] as const) assert.equal(billingReportLabel(key), label);
});

test("piece map retains both ROLs and dates while old consolidated maps retain their total", () => {
  const items = [first, next];
  const pieces = billingReportTable("mapa_pecas", items);
  assert.deepEqual(pieces.rows.map(row => row.slice(0, 2)), [["A", "02/11/2026"], ["B", "18/11/2026"]]);
  assert.deepEqual(billingReportTable("mapa", items).rows, [["—", "—", "Lençol", 3, "peça", 10, 30]]);
});

test("monthly map sums quantities by service date and separates distinct unit prices", () => {
  const table = billingReportTable("mapa_mensal", [next, first, { ...first, numero_rol: "C" }, { ...first, valor_unitario: 12, valor_total: 24 }]);
  assert.deepEqual(table.headers.slice(0, 3), ["Peça ou serviço", "02/11/2026", "18/11/2026"]);
  assert.deepEqual(table.rows, [["Lençol", 4, 1, 5, "peça", 10, 50], ["Lençol", 2, 0, 2, "peça", 12, 24]]);
  const html = billingReportTableHtml(billingReportTable("mapa_pecas", [{ ...first, produto: "<teste>" }]));
  assert.match(html, /&lt;teste&gt;/);
});
