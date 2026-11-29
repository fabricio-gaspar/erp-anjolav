import assert from "node:assert/strict";
import { test } from "node:test";
import { offsetOverviewDate, overviewDateRange, overviewLink, readDueSummary } from "../src/lib/overviewSummary.ts";
test("Prazos da Visão Geral preservam dia e operação ao mudar de mês", () => {
  assert.equal(offsetOverviewDate("2028-02-28",1), "2028-02-29");
  assert.deepEqual(overviewDateRange("2026-11-27","atrasado"), {end:"2026-11-26"});
  assert.deepEqual(overviewDateRange("2026-11-27","hoje"), {start:"2026-11-27",end:"2026-11-27"});
  assert.deepEqual(overviewDateRange("2026-11-27","proximo"), {start:"2026-11-28",end:"2026-12-04"});
  assert.equal(overviewLink("/admin/agenda","residencial",{inicio:undefined,pendentes:"1"}), "/admin/agenda?operacao=domestico&pendentes=1");
});
test("prazos com fonte ausente não são convertidos em zero", () => {
  assert.equal(readDueSummary({atrasado:{total:0,valor:0}}), undefined);
  const totals={atrasado:{total:1,valor:30},hoje:{total:0,valor:0},proximo:{total:0,valor:0}};
  assert.deepEqual(readDueSummary(totals), totals);
});
