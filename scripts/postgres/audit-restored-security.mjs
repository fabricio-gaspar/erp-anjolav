import pg from "pg";
import { pathToFileURL } from "node:url";

// Read-only preflight: restoring with --no-owner/--no-acl silently changes
// both SECURITY DEFINER owners and default PUBLIC EXECUTE privileges.
export async function auditRestoredSecurity(pool) {
  const client = await pool.connect();
  try {
    await client.query("begin read only");
    await client.query("set local statement_timeout = '8s'");
    const { rows } = await client.query(`
      select count(*)::int as security_definer,
             count(*) filter (where owner.rolsuper)::int as superuser_owned,
             count(*) filter (where has_function_privilege('public', p.oid, 'EXECUTE'))::int as public_executable
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      join pg_roles owner on owner.oid = p.proowner
      where n.nspname = any(array['public', 'private', 'auth', 'storage']) and p.prokind = 'f' and p.prosecdef
    `);
    await client.query("commit");
    const result = rows[0];
    return { ...result, definer_checks_pass: result.security_definer > 0 && result.superuser_owned === 0 && result.public_executable === 0 };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  if (!process.env.DATABASE_URL) {
    process.stderr.write("Configure DATABASE_URL de forma privada para verificar a restauração.\n");
    process.exitCode = 2;
    return;
  }
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const result = await auditRestoredSecurity(pool);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!result.definer_checks_pass) process.exitCode = 1;
  } catch (error) {
    // Do not print connection strings or database details from driver errors.
    process.stderr.write(`Auditoria não concluída (${error?.code || "erro"}).\n`);
    process.exitCode = 2;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
