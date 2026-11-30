import pg from "pg";

const { Pool } = pg;

export function createPool(config, logger = console) {
  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: config.dbPoolMax,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 4_000,
    maxUses: 5_000,
    ssl: config.databaseSsl ? { rejectUnauthorized: true } : false,
  });
  pool.on("error", (error) => logger.error?.("postgres_pool_error", { code: error.code, message: error.message }));
  return pool;
}

async function setLocal(client, key, value) {
  await client.query("select set_config($1, $2, true)", [key, value]);
}

export async function withTransaction(pool, config, callback, claims = null) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(`set local statement_timeout = '${config.dbStatementTimeoutMs}ms'`);
    await client.query(`set local lock_timeout = '${config.dbLockTimeoutMs}ms'`);
    await client.query("set local idle_in_transaction_session_timeout = '10s'");
    await client.query("set local role anjolav_api");

    if (claims) {
      await setLocal(client, "request.jwt.claim.sub", String(claims.sub));
      await setLocal(client, "request.jwt.claim.role", "authenticated");
      await setLocal(client, "request.jwt.claims", JSON.stringify(claims));
    }

    const result = await callback(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
