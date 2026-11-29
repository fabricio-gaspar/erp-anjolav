/* global Request, Response, Headers, TextDecoder, URL */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

function loadModule(name, runtime) {
  const source = readFileSync(new URL(`../supabase/functions/${name}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  runInNewContext(outputText, { ...runtime, exports });
  return exports;
}

function serve({ flag, admin = true }) {
  const tenantId = "11111111-1111-4111-8111-111111111111";
  const notices = [];
  let handler;
  const runtime = {
    Response, Headers, TextDecoder, Uint8Array,
    Deno: {
      env: { get: (name) => name === "ENABLE_DESTRUCTIVE_DATA_ADMIN" ? flag : "fixture" },
      serve: (fn) => { handler = fn; },
    },
  };
  const http = loadModule("_shared/http.ts", runtime);
  loadModule("data-administration/index.ts", {
    ...runtime,
    require: (name) => {
      if (name === "../_shared/http.ts") return http;
      if (name === "../_shared/auth.ts") return {
        requireAdmin: () => ({ ok: admin, tenantId, response: new Response(null, { status: 403 }) }),
      };
      return {
        createClient: () => ({
          from: (table) => {
            notices.push(table);
            return {
              select: () => ({
                eq: (column, value) => {
                  assert.equal(column, "tenant_id");
                  assert.equal(value, tenantId);
                  return { count: 1, error: null };
                },
              }),
            };
          },
        }),
      };
    },
  });

  return {
    notices,
    async request(operation, extra = {}) {
      return handler(new Request("http://127.0.0.1:5173", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation, table: "ordens_servico", tables: ["ordens_servico"], ...extra }),
      }));
    },
  };
}

for (const flag of ["true", "false"]) {
  test(`bulk deletion is disabled even when ENABLE_DESTRUCTIVE_DATA_ADMIN=${flag}`, async () => {
    const { request, notices } = serve({ flag });
    for (const operation of ["delete-all", "delete-table", "delete-tables", "delete-test-data"]) {
      const response = await request(operation);
      assert.equal(response.status, 403);
      assert.match((await response.json()).error, /bloqueada/);
    }
    assert.deepEqual(notices, []);
  });
}

test("admin can still read the export manifest and tenant data inventory", async () => {
  const { request, notices } = serve({ flag: "false" });
  const manifest = await request("export-manifest");
  assert.equal(manifest.status, 200);
  assert.equal((await manifest.json()).data.scope, "tenant-operational-partial");
  const stats = await request("stats");
  assert.equal(stats.status, 200);
  assert.equal((await stats.json()).data.canDeleteTestData, false);
  assert.ok(notices.includes("ordens_servico"));
  assert.equal((await serve({ flag: "true", admin: false }).request("export-manifest")).status, 403);
});


test("changing the active tenant interrupts a paginated administrative operation", async () => {
  const { request, notices } = serve({ flag: "true" });
  for (const op of ["stats", "export-manifest", "export-page", "import-page"]) {
    const response = await request(op, { expectedTenantId: "22222222-2222-4222-8222-222222222222" });
    assert.equal(response.status, 409);
  }
  assert.deepEqual(notices, []);
});
