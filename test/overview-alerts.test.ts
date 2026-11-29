import { test } from "node:test";
import assert from "node:assert/strict";
import { billingClosingLink, cashClosingDifference, getCashClosingState, readClosingTime } from "../src/lib/overviewAlerts.ts";

test("cash reminder uses the date of opening and the São Paulo cutoff", () => {
  const opened = "2026-11-27T13:00:00.000Z";
  assert.equal(getCashClosingState(opened, "18:00", new Date("2026-11-27T20:59:00Z")), "open");
  assert.equal(getCashClosingState(opened, "18:00", new Date("2026-11-27T21:00:00Z")), "overdue");
  assert.equal(getCashClosingState(opened, "18:00", new Date("2026-11-28T12:00:00Z")), "overdue");
  assert.equal(getCashClosingState(opened, null, new Date("2026-11-28T12:00:00Z")), "unscheduled");
  assert.equal(getCashClosingState(null, "18:00", new Date("2026-11-28T12:00:00Z")), "closed");
  assert.equal(readClosingTime("18:00:00"), "18:00");
  assert.equal(readClosingTime("24:00"), null);
});

test("cash differences do not disappear when shortages and surpluses cancel", () => {
  assert.equal(cashClosingDifference({ diferenca_dinheiro: -10.15, diferenca_pix: "10.15" }, 0), 20.30);
  assert.equal(cashClosingDifference(null, -3.15), 3.15);
  assert.equal(cashClosingDifference({}, 0), 0);
});

test("industrial alert link preserves client and the complete closing period", () => {
  const url = new URL(billingClosingLink("client", "2026-10-26", "2026-11-25"), "https://example.com");
  assert.equal(url.pathname, "/admin/financeiro/lancamentos");
  assert.deepEqual(Object.fromEntries(url.searchParams), { tab: "periodo", cliente: "client", inicio: "2026-10-26", fim: "2026-11-25" });
});
