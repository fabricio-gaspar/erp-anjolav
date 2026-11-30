import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { withTransaction } from "../src/database.mjs";

const databaseUrl = process.env.CORE_API_TEST_DATABASE_URL;
const enabled = process.env.CORE_API_INTEGRATION_TEST === "1" && process.env.CORE_API_TEST_DISPOSABLE === "1" && Boolean(databaseUrl);

test("claims legadas e atuais não vazam entre transações do pool", { skip: !enabled }, async () => {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  try {
    assert.equal((await pool.query("select current_database() as name")).rows[0].name, "anjolav_core_api_test");
    await pool.query(`create or replace function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim', true), ''), nullif(current_setting('request.jwt.claims', true), ''))::jsonb
    $$`);
    await pool.query("select set_config('request.jwt.claim', $1, false)", [JSON.stringify({ sub: "stale-user", aal: "aal2" })]);
    const config = { dbStatementTimeoutMs: 1000, dbLockTimeoutMs: 500 };
    const claims = { sub: "00000000-0000-4000-8000-000000000001", role: "authenticated", aal: "aal1" };
    const authenticated = await withTransaction(pool, config, async (client) => (await client.query("select auth.jwt() as jwt")).rows[0].jwt, claims);
    assert.deepEqual(authenticated, claims);
    const anonymous = await withTransaction(pool, config, async (client) => (await client.query("select auth.jwt() as jwt")).rows[0].jwt);
    assert.equal(anonymous, null);
  } finally {
    await pool.end();
  }
});
