import assert from "node:assert/strict";
import test from "node:test";
import { rejectAfterCommit, withTransaction } from "../src/database.mjs";

function fixture() {
  const queries = [];
  const client = { async query(sql) { queries.push(sql); }, release() { queries.push("release"); } };
  return { queries, pool: { async connect() { return client; } } };
}
const config = { dbStatementTimeoutMs: 1000, dbLockTimeoutMs: 500 };

test("rejeição deliberada confirma a transação antes de retornar erro", async () => {
  const { pool, queries } = fixture();
  const error = new Error("credencial inválida");
  await assert.rejects(withTransaction(pool, config, async (client) => {
    await client.query("security-effect");
    return rejectAfterCommit(error);
  }), (caught) => caught === error);
  assert.deepEqual(queries.slice(-3), ["security-effect", "commit", "release"]);
  assert.equal(queries.includes("rollback"), false);
});

test("falha inesperada reverte a transação", async () => {
  const { pool, queries } = fixture();
  await assert.rejects(withTransaction(pool, config, async () => { throw new Error("falha"); }), /falha/);
  assert.deepEqual(queries.slice(-2), ["rollback", "release"]);
  assert.equal(queries.includes("commit"), false);
});
