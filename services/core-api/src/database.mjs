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

// A database can answer SELECT 1 while a restored schema still cannot issue
// sessions. Validate the minimum authentication contract as the API role.
export async function checkDatabaseReadiness(pool, config) {
  return withTransaction(pool, config, async (client) => {
    const { rows: [state] } = await client.query(`
      select current_user = 'anjolav_api' as api_role,
        row_security_active(to_regclass('public.funcionarios')) as employee_rls,
        coalesce(has_function_privilege(to_regprocedure('public.get_my_tenant_context()'), 'EXECUTE'), false)
          and coalesce(has_function_privilege(to_regprocedure('public.get_my_security_context()'), 'EXECUTE'), false) as context_access,
        coalesce(has_table_privilege(to_regclass('app_auth.refresh_tokens'), 'INSERT'), false)
          and coalesce(has_table_privilege(to_regclass('app_auth.refresh_tokens'), 'UPDATE'), false)
          and coalesce(has_table_privilege(to_regclass('app_auth.login_events'), 'INSERT'), false) as auth_write
    `);
    if (!state?.api_role || !state.employee_rls || !state.context_access || !state.auth_write) {
      throw Object.assign(new Error('Contrato de autenticação indisponível.'), { code: 'auth_schema_unavailable' });
    }
    await client.query('select session_version from app_auth.accounts limit 0');
    await client.query('select session_version, family_id from app_auth.refresh_tokens limit 0');
    await client.query('select session_version, origin_session_id from app_auth.mfa_challenges limit 0');
  });
}
