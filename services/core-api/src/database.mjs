import pg from "pg";

const { Pool } = pg;

class RejectionAfterCommit {
  constructor(error) { this.error = error; }
}

// Reserve this for deliberate rejections whose security side effects must persist.
export function rejectAfterCommit(error) {
  return new RejectionAfterCommit(error);
}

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
  let result;
  try {
    await client.query("begin");
    await client.query(`set local statement_timeout = '${config.dbStatementTimeoutMs}ms'`);
    await client.query(`set local lock_timeout = '${config.dbLockTimeoutMs}ms'`);
    await client.query("set local idle_in_transaction_session_timeout = '10s'");
    await client.query("set local role anjolav_api");

    // The restored auth.jwt() prefers the legacy singular setting. Reset all
    // claim variants per transaction so pooled connections cannot inherit a
    // different identity or a stale MFA level.
    const serializedClaims = claims ? JSON.stringify(claims) : "";
    await setLocal(client, "request.jwt.claim.sub", claims ? String(claims.sub) : "");
    await setLocal(client, "request.jwt.claim.role", claims ? "authenticated" : "");
    await setLocal(client, "request.jwt.claim", serializedClaims);
    await setLocal(client, "request.jwt.claims", serializedClaims);

    result = await callback(client);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  if (result instanceof RejectionAfterCommit) throw result.error;
  return result;
}
