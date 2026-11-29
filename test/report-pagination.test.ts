import assert from "node:assert/strict";
import test from "node:test";
import { fetchReportPages } from "../src/lib/reportPagination.ts";

test("percorre todas as páginas e preserva resultados acima de mil registros", async () => {
  const records = Array.from({ length: 2300 }, (_, index) => index);
  const result = await fetchReportPages(async (from, to) => ({ rows: records.slice(from, to + 1), count: records.length }));
  assert.deepEqual(result, { rows: records, total: 2300, limited: false });
});

test("sinaliza uma consulta limitada e uma página menor que o total informado", async () => {
  const records = Array.from({ length: 12000 }, (_, index) => index);
  const capped = await fetchReportPages(async (from, to) => ({ rows: records.slice(from, to + 1), count: records.length }));
  assert.equal(capped.rows.length, 10000);
  assert.equal(capped.limited, true);
  const short = await fetchReportPages(async () => ({ rows: records.slice(0, 500), count: records.length }));
  assert.equal(short.limited, true);
});

test("propaga erros de página sem devolver resultado parcial", async () => {
  await assert.rejects(fetchReportPages(async (from) => {
    if (from) throw new Error("erro de conexão");
    return { rows: [1, 2], count: 3 };
  }, 2), /erro de conexão/);
});
