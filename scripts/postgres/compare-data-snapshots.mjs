import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import pg from "pg";

const identifier = value => `"${value.replaceAll('"', '""')}"`;

async function beginSnapshot(client) {
  await client.query(`begin isolation level repeatable read read only;
    set local search_path=pg_catalog;
    set local row_security=off;
    set local statement_timeout='60s';
    set local lock_timeout='3s';
    set local timezone='UTC';
    set local datestyle='ISO, YMD';
    set local intervalstyle='iso_8601';
    set local bytea_output='hex';
    set local extra_float_digits=3;`);
  const { rows } = await client.query(`select n.nspname as schema, c.relname as name,
      array_agg(a.attname || ':' || pg_catalog.format_type(a.atttypid, a.atttypmod) order by a.attname collate "C") as columns
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
    where c.relkind in ('r','p') and not c.relispartition
      and (n.nspname in ('public', 'private') or (n.nspname='storage' and c.relname in ('buckets','objects')))
      and (n.nspname,c.relname) <> ('public','anjolav_schema_migrations')
    group by n.nspname,c.relname order by n.nspname,c.relname`);
  return new Map(rows.map(table => [JSON.stringify([table.schema, table.name]), table]));
}

async function fingerprint(client, table) {
  const qualified = `${identifier(table.schema)}.${identifier(table.name)}`;
  await client.query(`declare data_comparison no scroll cursor for
    select pg_catalog.to_jsonb(t)::text collate "C" as payload from ${qualified} t order by 1`);
  const hash = createHash("sha256");
  let count = 0;
  while (true) {
    const { rows } = await client.query("fetch forward 500 from data_comparison");
    for (const { payload } of rows) {
      // A length prefix prevents different row boundaries from hashing alike.
      hash.update(`${Buffer.byteLength(payload)}:`);
      hash.update(payload);
    }
    count += rows.length;
    if (rows.length < 500) break;
  }
  await client.query("close data_comparison");
  return { count, digest: hash.digest("hex") };
}

// Compare snapshots taken after writes to the source have been suspended.
// RLS filtering or a lock timeout aborts the comparison rather than hiding rows.
export async function compareSnapshots(source, destination) {
  try {
    const [before, after] = await Promise.all([beginSnapshot(source), beginSnapshot(destination)]);
    if (!before.has(JSON.stringify(["public", "clientes"])) || !before.has(JSON.stringify(["public", "ordens_servico"]))) {
      throw Object.assign(new Error("A origem não contém as tabelas do ERP."), { code: "invalid_source" });
    }
    let identical = 0;
    const differences = [];
    for (const [key, table] of before) {
      const name = `${table.schema}.${table.name}`;
      const restored = after.get(key);
      if (!restored || JSON.stringify(table.columns) !== JSON.stringify(restored.columns)) {
        differences.push({ table: name, reason: restored ? "columns_differ" : "missing" });
        continue;
      }
      const [left, right] = await Promise.all([fingerprint(source, table), fingerprint(destination, table)]);
      if (left.digest === right.digest && left.count === right.count) identical++;
      else differences.push({ table: name, reason: "rows_differ", sourceRows: left.count, destinationRows: right.count });
    }
    return { sourceTables: before.size, identical, differences,
      destinationOnly: [...after].filter(([key]) => !before.has(key)).map(([, t]) => `${t.schema}.${t.name}`) };
  } finally {
    await Promise.allSettled([source.query("rollback"), destination.query("rollback")]);
  }
}

async function main() {
  const sourceUrl = process.env.ANJOLAV_SOURCE_DATABASE_URL;
  const destinationUrl = process.env.ANJOLAV_DESTINATION_DATABASE_URL;
  if (!sourceUrl || !destinationUrl || sourceUrl === destinationUrl) {
    process.stderr.write("Configure duas URLs PostgreSQL distintas e privadas.\n");
    process.exitCode = 2;
    return;
  }
  const source = new pg.Client({ connectionString: sourceUrl, connectionTimeoutMillis: 5000 });
  const destination = new pg.Client({ connectionString: destinationUrl, connectionTimeoutMillis: 5000 });
  try {
    await Promise.all([source.connect(), destination.connect()]);
    const result = await compareSnapshots(source, destination);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (result.differences.length) process.exitCode = 1;
  } catch (error) {
    const code = /^[A-Za-z0-9_]+$/.test(error?.code ?? "") ? error.code : "erro";
    process.stderr.write(`Comparação interrompida (${code}).\n`);
    process.exitCode = 2;
  } finally {
    await Promise.allSettled([source.end(), destination.end()]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
