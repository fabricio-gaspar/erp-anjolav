#!/usr/bin/env node
// Local, offline provisioning of private copies. Usage and manifest schema:
// node scripts/postgres/provision-private-files.mjs --apply|--verify \
//   --manifest /absolute/manifest.json --source /absolute/private-source-dir \
//   --destination /absolute/private-store-dir --socket /absolute/pg-socket-dir \
//   --port 5432 --database local_copy --user local_reader
//
// {"version":2,"objects":[{"objectId":"uuid","tenantId":"uuid",
// "bucket":"order-attachments","path":"tenant/order/avaria/file.jpg",
// "sha256":"64 lowercase hex chars","sizeBytes":123,"source":"copy-1",
// "objectVersion":"version from storage.objects, or null"}]}
// Legacy version 1 is accepted, but cannot verify storage.objects.version.
// All UUIDs are canonical lowercase v1-v5 UUIDs; path examples use UUIDs.
// The manifest and copies must be produced by a trusted export from the same
// frozen local database snapshot. A digest proves integrity, not provenance.
// Use only a quiescent, isolated copy: an MVCC snapshot cannot stop concurrent
// changes to metadata or the original external storage. The DB is queried via
// Unix socket in a read-only transaction and is never modified by this tool.
// Both directories and every parent must be controlled by this service account;
// Node lacks openat and cannot defend against concurrent replacement of parent
// directories. Do not use network mounts or run on a production machine.

import { constants } from "node:fs";
import { lstat, open, realpath, link, unlink } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { physicalKey } from "../../services/core-api/src/file-service.mjs";

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_MANIFEST = 5 * 1024 * 1024;
const MAX_OBJECTS = 5000;
const U = "[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const UUID = new RegExp(`^${U}$`);
const PATTERNS = Object.freeze({
  "order-attachments": new RegExp(`^${U}/${U}/(?:recebimento|avaria|qualidade|documento|outro)/${U}\\.(?:jpg|jpeg|png|webp|pdf)$`),
  "delivery-evidence": new RegExp(`^${U}/${U}/${U}/(?:photo|signature)/${U}\\.(?:jpg|jpeg|png|webp)$`),
});
const HASH = /^[0-9a-f]{64}$/;
const NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const DB_NAME = /^[a-zA-Z_][a-zA-Z0-9_-]{0,62}$/;

class ProvisionError extends Error {}
function fail(message) { throw new ProvisionError(message); }
function hasKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}
function absolute(value) {
  if (typeof value !== "string" || !path.isAbsolute(value) || value.includes("\0")) fail("Caminho absoluto obrigatório.");
  return path.resolve(value);
}
function parseArgs(argv) {
  const options = {};
  const values = new Set(["manifest", "source", "destination", "socket", "port", "database", "user"]);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--apply" || arg === "--verify") {
      if (options.mode) fail("Escolha somente --apply ou --verify.");
      options.mode = arg.slice(2);
    } else if (arg.startsWith("--") && values.has(arg.slice(2)) && !Object.hasOwn(options, arg.slice(2))) {
      if (!argv[i + 1] || argv[i + 1].startsWith("--")) fail("Argumento obrigatório ausente.");
      options[arg.slice(2)] = argv[++i];
    } else fail("Argumento desconhecido ou duplicado.");
  }
  if (!options.mode || [...values].some((key) => !options[key])) fail("Argumentos obrigatórios ausentes; consulte o cabeçalho do utilitário.");
  for (const key of ["manifest", "source", "destination", "socket"]) options[key] = absolute(options[key]);
  if (!/^[0-9]{1,5}$/.test(options.port) || +options.port < 1 || +options.port > 65535 ||
      !DB_NAME.test(options.database) || !DB_NAME.test(options.user)) fail("Conexão local inválida.");
  options.port = Number(options.port);
  if (options.source === options.destination) fail("Origem e destino devem ser distintos.");
  return options;
}

function checkPrivate(stat, kind) {
  if (typeof process.getuid !== "function" || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0 ||
      (kind === "directory" ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)) {
    fail("Arquivo ou diretório não é privado, regular e de propriedade do usuário.");
  }
}
async function privateDirectory(value) {
  const initial = await lstat(value);
  checkPrivate(initial, "directory");
  if (await realpath(value) !== value) fail("Caminho de diretório contém link simbólico.");
  return async () => {
    const now = await lstat(value);
    checkPrivate(now, "directory");
    if (now.dev !== initial.dev || now.ino !== initial.ino || await realpath(value) !== value) fail("Diretório foi substituído.");
  };
}
async function readPrivate(file, max, expectedSize) {
  if (!constants.O_NOFOLLOW || !constants.O_NONBLOCK) fail("Proteções de arquivos indisponíveis.");
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await handle.stat();
    checkPrivate(before, "file");
    if (before.size > max || (expectedSize !== undefined && before.size !== expectedSize)) fail("Tamanho de arquivo divergente.");
    const data = Buffer.alloc(before.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const after = await handle.stat();
    checkPrivate(after, "file");
    if (offset !== before.size || after.size !== before.size || after.dev !== before.dev || after.ino !== before.ino ||
        after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs) fail("Arquivo mudou durante a leitura.");
    return data.subarray(0, offset);
  } finally { await handle.close(); }
}
function validateManifest(manifest) {
  if (!hasKeys(manifest, ["version", "objects"]) || ![1, 2].includes(manifest.version) ||
      !Array.isArray(manifest.objects) || manifest.objects.length < 1 || manifest.objects.length > MAX_OBJECTS) fail("Manifesto inválido.");
  const ids = new Set(), refs = new Set(), sources = new Set(), keys = new Set();
  for (const item of manifest.objects) {
    const fields = ["objectId", "tenantId", "bucket", "path", "sha256", "sizeBytes", "source"];
    if (manifest.version === 2) fields.push("objectVersion");
    if (!hasKeys(item, fields) ||
        typeof item.objectId !== "string" || !UUID.test(item.objectId) || typeof item.tenantId !== "string" || !UUID.test(item.tenantId) ||
        typeof item.bucket !== "string" || !Object.hasOwn(PATTERNS, item.bucket) || typeof item.path !== "string" ||
        !PATTERNS[item.bucket].test(item.path) || item.path.split("/")[0] !== item.tenantId ||
        typeof item.sha256 !== "string" || !HASH.test(item.sha256) || !Number.isSafeInteger(item.sizeBytes) ||
        item.sizeBytes < 1 || item.sizeBytes > MAX_BYTES || typeof item.source !== "string" || !NAME.test(item.source) ||
        (manifest.version === 2 && item.objectVersion !== null &&
          (typeof item.objectVersion !== "string" || Buffer.byteLength(item.objectVersion, "utf8") > 256))) fail("Objeto inválido no manifesto.");
    const ref = JSON.stringify([item.bucket, item.path]);
    const key = physicalKey(item);
    if (ids.has(item.objectId) || refs.has(ref) || sources.has(item.source) || keys.has(key)) fail("Objeto duplicado no manifesto.");
    ids.add(item.objectId); refs.add(ref); sources.add(item.source); keys.add(key);
  }
  return manifest;
}
async function verifiedBytes(file, item) {
  const bytes = await readPrivate(file, MAX_BYTES, item.sizeBytes);
  if (createHash("sha256").update(bytes).digest("hex") !== item.sha256) fail("Hash de arquivo divergente.");
  return bytes;
}
async function absent(file) {
  try { await lstat(file); } catch (error) { if (error.code === "ENOENT") return; throw error; }
  fail("Objeto de destino já existe; substituição recusada.");
}
async function publish(directory, checkDirectory, item, bytes) {
  await checkDirectory();
  const final = path.join(directory, physicalKey(item));
  const temp = path.join(directory, `.provision-${randomBytes(24).toString("hex")}`);
  let handle, created = false;
  try {
    handle = await open(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    created = true;
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = undefined;
    await checkDirectory();
    // link(2) atomically fails on any existing destination, including symlinks.
    // The temporary link is removed immediately; while two links exist the
    // object-store rejects reads. A crash may require manual recovery.
    await link(temp, final);
  } finally {
    if (handle) await handle.close();
    if (created) await unlink(temp);
  }
}

export async function run(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  const checkSource = await privateDirectory(options.source);
  const checkDestination = await privateDirectory(options.destination);
  const manifestFile = await realpath(options.manifest);
  if (manifestFile !== options.manifest) fail("Manifesto contém link simbólico no caminho.");
  const manifest = validateManifest(JSON.parse((await readPrivate(manifestFile, MAX_MANIFEST)).toString("utf8")));
  const socketStat = await lstat(options.socket);
  if (!socketStat.isDirectory() || await realpath(options.socket) !== options.socket) fail("Diretório de socket local inválido.");
  const client = new pg.Client({ host: options.socket, port: options.port, database: options.database, user: options.user,
    password: process.env.ANJOLAV_LOCAL_PG_PASSWORD ?? "", ssl: false, connectionTimeoutMillis: 5000 });
  let connected = false;
  try {
    await client.connect(); connected = true;
    await client.query("begin isolation level repeatable read read only");
    await client.query("set local statement_timeout = '10s'");
    const local = await client.query("select inet_server_addr() is null as unix_socket, current_setting('transaction_read_only') = 'on' as read_only");
    if (local.rows.length !== 1 || local.rows[0].unix_socket !== true || local.rows[0].read_only !== true) fail("Banco não é local ou não é somente leitura.");
    // Validate every binding and source before publishing any file.
    for (const item of manifest.objects) {
      const result = await client.query(`select o.id::text as id, o.bucket_id, o.name, o.metadata->>'size' as size,
          o.version::text as object_version
        from storage.objects o where o.id = $1::uuid and o.bucket_id = $2 and o.name = $3
          and split_part(o.name, '/', 1) = $4`, [item.objectId, item.bucket, item.path, item.tenantId]);
      const row = result.rows?.length === 1 ? result.rows[0] : null;
      if (!row || row.id !== item.objectId || row.bucket_id !== item.bucket || row.name !== item.path ||
          row.size !== String(item.sizeBytes) || (manifest.version === 2 && row.object_version !== item.objectVersion)) {
        fail("Manifesto não corresponde ao banco local.");
      }
      await checkSource();
      await verifiedBytes(path.join(options.source, item.source), item);
      await checkDestination();
      const destination = path.join(options.destination, physicalKey(item));
      if (options.mode === "apply") await absent(destination);
      else await verifiedBytes(destination, item);
    }
    if (options.mode === "apply") {
      for (const item of manifest.objects) {
        await checkSource();
        const bytes = await verifiedBytes(path.join(options.source, item.source), item);
        await publish(options.destination, checkDestination, item, bytes);
      }
    }
    await client.query("commit");
    return { mode: options.mode, manifestVersion: manifest.version, objects: manifest.objects.length };
  } catch (error) {
    if (connected) await client.query("rollback").catch(() => {});
    throw error;
  } finally { if (connected) await client.end().catch(() => {}); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await run();
    console.log(JSON.stringify(result));
  } catch (error) {
    // Driver errors may contain credentials or paths; emit only safe codes.
    const detail = error instanceof ProvisionError ? error.message : /^[A-Z0-9_]{1,32}$/.test(error?.code || "") ? error.code : "verificacao_falhou";
    console.error(`Provisionamento interrompido: ${detail}`);
    process.exitCode = 1;
  }
}
