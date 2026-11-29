import { test } from "node:test";
import assert from "node:assert/strict";
import { adminScopedHref, parseOperationFilter } from "../src/lib/operations.ts";
import { receivableDocument } from "../src/lib/financialAccountDirectory.ts";

test("o filtro administrativo preserva os outros parâmetros da tela", () => {
  assert.equal(adminScopedHref("/admin/operacoes/delivery?dia=2026-11-27#entregas", "industrial"),
    "/admin/operacoes/delivery?dia=2026-11-27&operacao=industrial#entregas");
  assert.equal(adminScopedHref("/admin/financeiro/contas-receber?operacao=industrial&receber_situacao=aberto", "all"),
    "/admin/financeiro/contas-receber?receber_situacao=aberto");
  assert.equal(parseOperationFilter("residencial"), "domestico");
});

test("o destino de um recebível usa apenas o identificador do documento de origem", () => {
  const invoice = "73700000-0000-4000-8000-000000000080";
  const order = "73700000-0000-4000-8000-000000000032";
  assert.equal(receivableDocument({ fatura_id: invoice, rol_id: order, origem_operacao: "industrial" })?.href,
    `/admin/financeiro/lancamentos?tab=faturas&fatura=${invoice}&operacao=industrial`);
  assert.equal(receivableDocument({ rol_id: order, origem_operacao: "domestico" })?.href,
    `/admin/operacoes/ordens?id=${order}&operacao=domestico`);
  assert.equal(receivableDocument({ rol_id: "movimentacao" }), null);
  assert.equal(receivableDocument({ fatura_id: null, rol_id: null }), null);
});
