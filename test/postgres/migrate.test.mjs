import assert from "node:assert/strict";
import test from "node:test";

import { parseArguments, sha256 } from "../../scripts/postgres/migrate.mjs";

test("parseArguments aceita os guardrails da promoção", () => {
  assert.deepEqual(parseArguments(["--allow-main", "--check", "--dry-run"]), {
    allowMain: true,
    check: true,
    dryRun: true,
  });
});

test("parseArguments bloqueia argumentos inesperados", () => {
  assert.throws(() => parseArguments(["--force"]), /Argumento desconhecido/);
});

test("sha256 é determinístico para o conteúdo da migration", () => {
  assert.equal(sha256("select 1;"), sha256("select 1;"));
  assert.notEqual(sha256("select 1;"), sha256("select 2;"));
});
