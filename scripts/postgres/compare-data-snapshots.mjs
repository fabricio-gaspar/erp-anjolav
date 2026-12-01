import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import process from "node:process";
import { pathToFileURL } from "node:url";
import pg from "pg";

const identifier = value => `"${value.replaceAll('"', '""')}"`;

async function beginSnapshot(client, { full, excludedSchemas }) {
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
  const scope = full
    ? "n.nspname !~ '^pg_' and n.nspname <> 'information_schema' and not (n.nspname = any($1::text[]))"
    : `(n.nspname in ('public', 'private') or (n.nspname='storage' and c.relname in ('buckets','objects')))
      and (n.nspname,c.relname) <> ('public','anjolav_schema_migrations')`;
  const params = full ? [excludedSchemas] : [];
  const { rows } = await client.query(`select n.nspname as schema, c.relname as name, c.relkind as kind,
      coalesce(array_agg(a.attname || ':' || pg_catalog.format_type(a.atttypid, a.atttypmod)
        order by ${full ? "a.attnum" : 'a.attname collate "C"'}) filter (where a.attname is not null), '{}') as columns
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    left join pg_catalog.pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
    where c.relkind in ('r','p') ${full ? "" : "and not c.relispartition and a.attname is not null"}
      and ${scope}
    group by n.nspname,c.relname,c.relkind order by n.nspname,c.relname`, params);
  const tables = new Map(rows.map(table => [JSON.stringify([table.schema, table.name]), table]));
  if (!full) return { tables };

  const unsupported = await client.query(`select
    exists (select from pg_catalog.pg_largeobject_metadata) or
    exists (select from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
            where c.relkind = 'f' and ${scope}) as present`, params);
  if (unsupported.rows[0].present) {
    throw Object.assign(new Error("A comparação completa requer tratamento de large objects ou tabelas externas."),
      { code: "unsupported_data" });
  }
  const sequences = await client.query(`select n.nspname as schema, c.relname as name,
    jsonb_build_array(s.seqstart::text,s.seqincrement::text,s.seqmax::text,s.seqmin::text,
      s.seqcache::text,s.seqcycle,pg_catalog.format_type(s.seqtypid,null)) as definition
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    join pg_catalog.pg_sequence s on s.seqrelid=c.oid where ${scope}
    order by n.nspname collate "C", c.relname collate "C"`, params);
  const sequenceStates = new Map();
  for (const { schema, name, definition } of sequences.rows) {
    const state = await client.query(`select last_value::text, is_called from ${identifier(schema)}.${identifier(name)}`);
    sequenceStates.set(JSON.stringify([schema, name]), { schema, name, definition, ...state.rows[0] });
  }
  return { tables, sequenceStates };
}

async function fingerprint(client, table, full) {
  const qualified = `${identifier(table.schema)}.${identifier(table.name)}`;
  const relation = full ? `only ${qualified}` : qualified;
  // Composite output preserves array bounds and the original text of json columns.
  const payload = full ? "t::text" : "pg_catalog.to_jsonb(t)::text";
  await client.query(`declare data_comparison no scroll cursor for
    select ${payload} collate "C" as payload from ${relation} t order by 1`);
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
export async function compareSnapshots(source, destination, { full = false, excludedSchemas = [] } = {}) {
  try {
    const options = { full, excludedSchemas };
    const [leftSnapshot, rightSnapshot] = await Promise.all([beginSnapshot(source, options), beginSnapshot(destination, options)]);
    const before = leftSnapshot.tables;
    const after = rightSnapshot.tables;
    const required = [["public", "clientes"], ["public", "ordens_servico"]];
    if (full) required.push(["auth", "users"], ["storage", "buckets"], ["storage", "objects"]);
    if (required.some(table => !before.has(JSON.stringify(table)))) {
      throw Object.assign(new Error("A origem não contém as tabelas do ERP."), { code: "invalid_source" });
    }
    let identical = 0;
    const differences = [];
    for (const [key, table] of before) {
      const name = `${table.schema}.${table.name}`;
      const restored = after.get(key);
      if (!restored || (full && table.kind !== restored.kind) || JSON.stringify(table.columns) !== JSON.stringify(restored.columns)) {
        differences.push({ table: name, reason: restored ? "columns_differ" : "missing" });
        continue;
      }
      const [left, right] = await Promise.all([fingerprint(source, table, full), fingerprint(destination, restored, full)]);
      if (left.digest === right.digest && left.count === right.count) identical++;
      else differences.push({ table: name, reason: "rows_differ", sourceRows: left.count, destinationRows: right.count });
    }
    const result = { sourceTables: before.size, identical, differences,
      destinationOnly: [...after].filter(([key]) => !before.has(key)).map(([, t]) => `${t.schema}.${t.name}`) };
    if (full) {
      const left = leftSnapshot.sequenceStates;
      const right = rightSnapshot.sequenceStates;
      const keys = new Set([...left.keys(), ...right.keys()]);
      result.sequences = left.size;
      result.sequenceDifferences = [...keys]
        .filter(key => JSON.stringify(left.get(key)) !== JSON.stringify(right.get(key)))
        .map(key => JSON.parse(key).join("."));
    }
    return result;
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
