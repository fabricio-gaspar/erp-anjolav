import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { URL } from "node:url";
import { runInNewContext } from "node:vm";
import { QueryClient } from "@tanstack/react-query";
import ts from "typescript";

test("PDV e offline compartilham as páginas, inclusive quando o último nome se repete e contém caracteres reservados", async () => {
  const name = 'Lavanderia "A", (B) \\ C';
  const rows = Array.from({ length: 501 }, (_, index) => ({ id: String(index), razao_social: name }));
  const requests = [];
  const db = {
    from(table) {
      const filters = {};
      requests.push(filters);
      assert.equal(table, "clientes");
      return {
        select() { return this; },
        order() { return this; },
        limit(n) { assert.equal(n, 500); return this; },
        filter(key, op, value) { filters[key] = value; return this; },
        in(key, values) { filters[key] = [...values]; return this; },
        gte(key, value) { filters[key] = value; return this; },
        or(expr) { filters.or = expr; return this; },
        then(resolve) { resolve({ data: filters.or ? rows.slice(500) : rows.slice(0, 500) }); },
      };
    },
  };
  const source = readFileSync(new URL("../src/lib/clientCatalogQuery.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  runInNewContext(outputText, { exports, require: (module) => module.endsWith("/client") ? { supabase: db }
    : { clientClassificationValuesForArea: () => ["domestico", "residencial"] } });
  const cache = new QueryClient();
  const query = () => cache.fetchQuery(exports.clientCatalogQuery("operador", "empresa", "residencial"));
  const [pdv, offline] = await Promise.all([query(), query()]);
  assert.equal(requests.length, 2);
  assert.deepEqual(Array.from(pdv, (row) => row.id), rows.map((row) => row.id));
  assert.equal(pdv, offline);
  assert.equal(requests[1].tenant_id, "empresa");
  assert.equal(requests[1].razao_social, name);
  const quoted = JSON.stringify(name);
  assert.equal(requests[1].or, `razao_social.gt.${quoted},and(razao_social.eq.${quoted},id.gt.499)`);
  cache.clear();
});
