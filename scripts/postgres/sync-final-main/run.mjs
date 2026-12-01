#!/usr/bin/env node
import { spawn } from "node:child_process";
import console from "node:console";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, readFile, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { Readable, Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import pg from "pg";
import { compareSnapshots } from "../compare-data-snapshots.mjs";

const project = "uomhckyqghkcnctbdwvp";
const unsupportedSchemas = ["graphql", "graphql_public", "vault"];
const identifier = value => '"' + value.replaceAll('"', '""') + '"';
const json = value => JSON.stringify(value, null, 2) + "\n";
const usage = "Uso: run.mjs (--ensaio-local ou --origem-oficial) --gravacoes-suspensas DIRETORIO_ABSOLUTO anjolav_main_candidato_ID";

class ProcedureError extends Error {}

function requireCondition(condition, message) {
  if (!condition) throw new ProcedureError(message);
}

function env(name) {
  const value = process.env[name];
  requireCondition(value, `Variável obrigatória ausente: ${name}.`);
  return value;
}

async function localConnection(label, database, user) {
  const host = env(`ANJOLAV_${label}_SOCKET`);
  const port = Number(process.env[`ANJOLAV_${label}_PORT`] ?? "5432");
  requireCondition(path.isAbsolute(host) && host === await realpath(host) &&
    Number.isInteger(port) && port >= 1 && port <= 65535, `Socket ${label} inválido.`);
  requireCondition((await stat(path.join(host, `.s.PGSQL.${port}`))).isSocket(), `Socket ${label} ausente.`);
  return { host, port, database, user, password: process.env[`ANJOLAV_${label}_PASSWORD`] ?? "", ssl: false };
}

async function sourceConnection(local) {
  const database = env("ANJOLAV_SOURCE_DATABASE");
  const user = env("ANJOLAV_SOURCE_USER");
  if (local) {
    requireCondition(database === "anjolav_sync_fixture", "Use o banco fictício anjolav_sync_fixture no ensaio.");
    return localConnection("SOURCE", database, user);
  }
  const host = env("ANJOLAV_SOURCE_HOST");
  const direct = host === `db.${project}.supabase.co`;
  const pooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(host) && user.endsWith(`.${project}`);
  requireCondition(database === "postgres" && (direct || pooler), "A origem deve ser o PostgreSQL do projeto oficial.");
  const caFile = env("ANJOLAV_SOURCE_CA_FILE");
  return { host, port: 5432, database, user, password: env("ANJOLAV_SOURCE_PASSWORD"),
    ssl: { ca: await readFile(caFile, "utf8"), rejectUnauthorized: true }, caFile };
}

async function connect(config) {
  const client = new pg.Client({ ...config, connectionTimeoutMillis: 5000, application_name: "anjolav_sync_final" });
  try {
    await client.connect();
    return client;
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
}

function nativeEnvironment(config, readOnly) {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("PG")));
  return {
    ...inherited,
    PGHOST: config.host, PGPORT: String(config.port), PGDATABASE: config.database, PGUSER: config.user,
    PGPASSWORD: config.password,
    PGSSLMODE: config.ssl ? "verify-full" : "disable",
    ...(config.caFile ? { PGSSLROOTCERT: config.caFile } : {}),
    PGCONNECT_TIMEOUT: "5", PGAPPNAME: "anjolav_sync_final",
    PGOPTIONS: readOnly ? "-c default_transaction_read_only=on" : "",
  };
}

async function runCommand(command, args, config, readOnly, diagnostics) {
  const child = spawn(command, args, { env: nativeEnvironment(config, readOnly), stdio: ["ignore", "pipe", diagnostics.fd] });
  const exited = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  const readOutput = async () => {
    child.stdout.setEncoding("utf8");
    let output = "";
    for await (const chunk of child.stdout) output += chunk;
    return output;
  };
  const [code, stdout] = await Promise.all([exited, readOutput()]);
  requireCondition(code === 0, `${command} falhou. Consulte o log privado da execução.`);
  return stdout;
}

async function sha256(file) {
  const digest = createHash("sha256");
  for await (const bytes of createReadStream(file)) digest.update(bytes);
  return digest.digest("hex");
}

async function verifySocket(client, database, dedicated = false) {
  const { rows: [identity] } = await client.query(`select current_database() as db, inet_server_addr() is null as socket,
    current_setting('listen_addresses') as addresses, current_setting('server_version_num')::int as version`);
  requireCondition(identity.db === database && identity.socket, "Identidade do banco local divergente.");
  if (!dedicated) return;
  requireCondition(identity.addresses === "" && Math.floor(identity.version / 10000) === 17,
    "O cluster candidato exige PostgreSQL 17 exclusivamente em socket Unix.");
  const { rowCount } = await client.query(`select from pg_database
    where datname not in ('postgres', 'template0', 'template1')
      and datname !~ '^anjolav_main_candidato_[a-z0-9_]{1,35}$'`);
  requireCondition(rowCount === 0, "O cluster candidato contém bancos de outro ambiente.");
}

async function checkExcludedSchemas(client) {
  const { rows } = await client.query(`select n.nspname as schema, c.relname as name, c.relkind
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = any($1::text[]) and c.relkind in ('r','p','f','S','m') and not c.relispartition`,
    [unsupportedSchemas]);
  for (const { schema, name, relkind } of rows) {
    if (relkind === "r" || relkind === "p") {
      const { rows: [result] } = await client.query(`select exists
        (select from ${identifier(schema)}.${identifier(name)} limit 1) as populated`);
      if (!result.populated) continue;
    }
    throw new ProcedureError("Um schema incompatível contém dados ou relações que exigem revisão.");
  }
}

async function storageInventory(client) {
  const { rows: buckets } = await client.query('select id, public from storage.buckets order by id collate "C"');
  const { rows: objects } = await client.query(`select id::text, bucket_id as bucket, name, version::text,
    metadata->>'size' as size, metadata->>'eTag' as etag from storage.objects order by id`);
  const bucketNames = new Set(buckets.map(({ id }) => id));
  const seen = new Set();
  for (const object of objects) {
    const reference = JSON.stringify([object.bucket, object.name]);
    requireCondition(bucketNames.has(object.bucket) && !seen.has(reference) &&
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(object.id) &&
      object.name && [object.bucket, ...object.name.split("/")].every(part => part && part !== "." && part !== "..") &&
      /^\d+$/.test(object.size ?? "") && Number.isSafeInteger(Number(object.size)),
    "Metadados de Storage inválidos ou incompletos.");
    seen.add(reference);
  }
  return { buckets, objects };
}

async function hashStorageObject(url, key, object, target) {
  const objectPath = [object.bucket, ...object.name.split("/")].map(encodeURIComponent).join("/");
  const headers = { apikey: key, "Cache-Control": "no-cache" };
  if (!key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${key}`;
  const response = await globalThis.fetch(`${url}/storage/v1/object/authenticated/${objectPath}`, {
    headers, redirect: "error", signal: globalThis.AbortSignal.timeout(120_000),
  });
  const tag = response.headers.get("etag");
  const normalizeTag = value => value.replace(/^W\//, "").replace(/^"|"$/g, "");
  if (response.status !== 200 || !response.body ||
      (object.etag && (!tag || normalizeTag(object.etag) !== normalizeTag(tag)))) {
    await response.body?.cancel();
    throw new ProcedureError("Leitura do Storage falhou ou a versão do objeto divergiu.");
  }
  let bytes = 0;
  const digest = createHash("sha256");
  const stream = new Transform({
    transform(block, encoding, done) {
      bytes += block.length;
      if (bytes > Number(object.size)) return done(new ProcedureError("O arquivo excede o tamanho do inventário."));
      digest.update(block);
      done(null, block);
    },
  });
  const output = target ? createWriteStream(target, { flags: "wx", mode: 0o600 })
    : new Writable({ write(block, encoding, done) { done(); } });
  await pipeline(Readable.fromWeb(response.body), stream, output);
  requireCondition(bytes === Number(object.size), "O tamanho do Storage divergiu do inventário.");
  return digest.digest("hex");
}

function compatibleToc(list) {
  return list.split("\n").map(line => {
    if (/^\d+; \d+ \d+ (?:EXTENSION -|COMMENT - EXTENSION) (?:pg_graphql|supabase_vault)(?: |$)/.test(line)) {
      return ";" + line;
    }
    return line;
  }).join("\n");
}

async function sync() {
  const [mode, freeze, output, candidate, ...rest] = process.argv.slice(2);
  const local = mode === "--ensaio-local";
  requireCondition((local || mode === "--origem-oficial") && freeze === "--gravacoes-suspensas" &&
    output && path.isAbsolute(output) && /^anjolav_main_candidato_[a-z0-9_]{1,35}$/.test(candidate ?? "") && !rest.length, usage);
  const outputDir = path.resolve(output);
  const parent = path.dirname(outputDir);
  const parentStat = await stat(parent);
  requireCondition(parent === await realpath(parent) && parentStat.isDirectory() &&
    (parentStat.mode & 0o077) === 0 && parentStat.uid === process.getuid(),
    "A execução exige um diretório pai privado e sem links.");
  const storageUrl = local ? env("ANJOLAV_STORAGE_URL") : `https://${project}.supabase.co`;
  requireCondition(!local || /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(storageUrl), "Storage de ensaio deve usar loopback.");
  const storageKey = env("ANJOLAV_STORAGE_BACKUP_KEY");
  const sourceConfig = await sourceConnection(local);
  const previousConfig = await localConnection("PREVIOUS", "anjolav_main", env("ANJOLAV_PREVIOUS_USER"));
  const maintenanceConfig = await localConnection("CANDIDATE", "postgres", env("ANJOLAV_CANDIDATE_USER"));
  // The cluster allowlist also rejects a second socket on either existing cluster.
  const sockets = [sourceConfig, previousConfig, maintenanceConfig].filter(config => !config.ssl);
  requireCondition(new Set(sockets.map(config => JSON.stringify([config.host, config.port]))).size === sockets.length,
    "Os sockets de origem, anterior e candidato devem ser distintos.");

  process.umask(0o077);
  try {
    await mkdir(outputDir, { mode: 0o700 });
  } catch (error) {
    if (error.code === "EEXIST") throw new ProcedureError("O diretório da execução já existe.");
    throw error;
  }
  const diagnostics = await open(path.join(outputDir, "commands.log"), "wx", 0o600);
  const artifact = name => path.join(outputDir, name);
  const write = (name, value) => writeFile(artifact(name), value, { flag: "wx", mode: 0o600 });
  const clients = [];
  const connectTracked = async config => {
    const client = await connect(config);
    clients.push(client);
    return client;
  };

  try {
    const previous = await connectTracked(previousConfig);
    await verifySocket(previous, "anjolav_main");
    await previous.end();
    const maintenance = await connectTracked(maintenanceConfig);
    await verifySocket(maintenance, "postgres", true);
    const existing = await maintenance.query("select from pg_database where datname=$1", [candidate]);
    requireCondition(existing.rowCount === 0, "O banco candidato já existe.");

    const source = await connectTracked(sourceConfig);
    if (local) await verifySocket(source, sourceConfig.database);
    const capture = async (config, readonly, command, ...args) => runCommand(command, args, config, readonly, diagnostics);

    const previousDump = artifact("previous.dump");
    await capture(previousConfig, true, "pg_dump", "-wFc", "--lock-wait-timeout=5s", "--file", previousDump);
    const previousToc = await capture(previousConfig, true, "pg_restore", "--list", previousDump);
    await write("previous.toc", previousToc);
    const previousHash = await sha256(previousDump);
    await write("previous.sha256", `${previousHash}  previous.dump\n`);

    const sourceDump = artifact("source.dump");
    const filesDir = artifact("files");
    await mkdir(filesDir, { mode: 0o700 });
    let inventory;
    const files = [];
    await source.query(`begin isolation level repeatable read read only;
      set local row_security=off; set local statement_timeout='60s'; set local lock_timeout='5s'`);
    try {
      const { rows: [{ id }] } = await source.query("select pg_export_snapshot() as id");
      await checkExcludedSchemas(source);
      inventory = await storageInventory(source);
      await capture(sourceConfig, true, "pg_dump", "-wFc", "--lock-wait-timeout=5s",
        "--no-publications", "--no-subscriptions", ...unsupportedSchemas.map(schema => `--exclude-schema=${schema}`),
        `--snapshot=${id}`, "--file", sourceDump);
      for (const object of inventory.objects) {
        const name = `files/${object.id}`;
        const sha = await hashStorageObject(storageUrl, storageKey, object, artifact(name));
        files.push({ ...object, size: Number(object.size), file: name, sha256: sha });
      }
    } finally {
      await source.query("rollback");
    }
    const sourceToc = await capture(maintenanceConfig, false, "pg_restore", "--list", sourceDump);
    await write("source.toc", sourceToc);
    await write("restore.toc", compatibleToc(sourceToc));
    const sourceHash = await sha256(sourceDump);
    await write("source.sha256", `${sourceHash}  source.dump\n`);
    await write("storage.json", json({ sourceDumpSha256: sourceHash, buckets: inventory.buckets, objects: files }));
    await write("files.sha256", files.map(file => `${file.sha256}  ${file.file}\n`).join(""));

    await maintenance.query(`create database ${identifier(candidate)} template template0`);
    await maintenance.query(`revoke connect on database ${identifier(candidate)} from public`);
    const candidateConfig = { ...maintenanceConfig, database: candidate };
    await capture(candidateConfig, false, "pg_restore", "-w", "--single-transaction", "--exit-on-error",
      "--no-owner", "--no-acl", "--use-list", artifact("restore.toc"), "--dbname", candidate, sourceDump);
    const destination = await connectTracked(candidateConfig);
    await verifySocket(destination, candidate);
    for (const [index, file] of files.entries()) {
      const restored = await sha256(artifact(file.file));
      const live = await hashStorageObject(storageUrl, storageKey, inventory.objects[index]);
      requireCondition(file.sha256 === restored && file.sha256 === live, "SHA-256 de arquivo divergente.");
    }

    await source.query("begin isolation level repeatable read read only; set local row_security=off; set local statement_timeout='60s'");
    try {
      await checkExcludedSchemas(source);
      requireCondition(json(await storageInventory(source)) === json(inventory), "O inventário de Storage mudou durante a execução.");
    } finally {
      await source.query("rollback");
    }
    const comparison = await compareSnapshots(source, destination, { full: true, excludedSchemas: unsupportedSchemas });
    await write("comparison.json", json(comparison));
    requireCondition(!comparison.differences.length && !comparison.destinationOnly.length && !comparison.sequenceDifferences.length,
      "Os dados ou as sequências divergem. Consulte comparison.json.");
    requireCondition(await sha256(previousDump) === previousHash && await sha256(sourceDump) === sourceHash,
      "O hash de um dump mudou durante a execução.");
    const report = { status: "dados_verificados", mode: local ? "ensaio_local" : "origem_oficial", candidate,
      finishedAt: new Date().toISOString(), tables: comparison.identical, sequences: comparison.sequences,
      buckets: inventory.buckets.length, files: files.length, excludedSchemas: unsupportedSchemas,
      previousDumpSha256: previousHash, sourceDumpSha256: sourceHash };
    await write("verified.json", json(report));
    process.stdout.write(json(report));
  } catch (error) {
    if (!(error instanceof ProcedureError)) {
      const code = /^[a-zA-Z0-9_]+$/.test(error?.code ?? "") ? error.code : "erro";
      await diagnostics.write(`Processo de sincronização: ${code}\n`);
    }
    throw error;
  } finally {
    await Promise.allSettled(clients.map(client => client.end()));
    await diagnostics.close();
  }
}

if (process.argv[2] === "--help" && process.argv.length === 3) {
  console.log(usage);
} else {
  try {
    await sync();
  } catch (error) {
    // PostgreSQL and operating system errors can contain sensitive configuration.
    if (error instanceof ProcedureError) console.error(error.message);
    else console.error("Sincronização interrompida. Consulte o procedimento e o log privado da execução.");
    process.exitCode = 1;
  }
}
