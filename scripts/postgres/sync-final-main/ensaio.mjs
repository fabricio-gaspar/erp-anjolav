#!/usr/bin/env node
// Three disposable PG 17 clusters on Unix sockets, and a fake loopback Storage.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFile, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import console from "node:console";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const procedure = fileURLToPath(new URL("./run.mjs", import.meta.url));
const root = await mkdtemp(path.join(await realpath(tmpdir()), "anjo-sync-"));
const started = [];
const port = 56329;
const user = "postgres";
const sourceDb = "anjolav_sync_fixture";
const previousDb = "anjolav_main";
const candidateName = suffix => `anjolav_main_candidato_${suffix}`;
const postgresEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("PG")));
const assets = [
  { id: "00000000-0000-4000-8000-000000000001", bucket: "order-attachments", name: "2026/Comprovante de teste.pdf", data: "%PDF-ficticio" },
  { id: "00000000-0000-4000-8000-000000000002", bucket: "delivery-evidence", name: "foto fictícia.jpg", data: "imagem ficticia" },
  { id: "00000000-0000-4000-8000-000000000003", bucket: "public-assets", name: "loja+teste.png", data: "logo ficticio" },
];

function run(command, args, options = {}) {
  return execFileSync(command, args, { encoding: "utf8", env: postgresEnv, ...options });
}

async function start(name) {
  const socket = path.join(root, name);
  const data = path.join(socket, "data");
  await mkdir(socket, { mode: 0o700 });
  run("initdb", ["--no-locale", "--encoding=UTF8", "-A", "trust", "-U", user, "-D", data]);
  run("pg_ctl", ["-D", data, "-l", path.join(socket, "postgres.log"), "-o",
    `-k ${socket} -p ${port} -c listen_addresses=''`, "-w", "start"]);
  started.push(data);
  return socket;
}

function sql(socket, db, statement) {
  return run("psql", ["-XAtqw", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", String(port), "-U", user, "-d", db, "-c", statement]).trim();
}

let handler;
const storage = createServer((req, res) => {
  try {
    const prefix = "/storage/v1/object/authenticated/";
    assert.equal(req.method, "GET");
    assert.equal(req.headers.authorization, "Bearer chave-ficticia");
    assert.ok(req.url.startsWith(prefix));
    const url = req.url.slice(prefix.length).split("/").map(decodeURIComponent).join("/");
    const object = assets.find(asset => url === `${asset.bucket}/${asset.name}`);
    assert.ok(object);
    const body = handler(object);
    res.writeHead(200, { etag: '"fixture-tag"', "Content-Length": Buffer.byteLength(body) });
    res.end(body);
  } catch (error) {
    res.writeHead(500).end();
    console.error(error);
  }
});

try {
  const source = await start("src");
  const previous = await start("old");
  const target = await start("new");
  sql(source, "postgres", `create database ${sourceDb}`);
  sql(previous, "postgres", `create database ${previousDb}`);
  sql(source, sourceDb, `
    create schema auth;
    create schema private;
    create schema storage;
    create schema vault;
    create table vault.secrets (value text);
    create table public.clientes (id int generated always as identity, nome text);
    create table public.ordens_servico (id int, cliente int, etiqueta text) partition by range (id);
    create table public.ordens_abertas partition of public.ordens_servico for values from (0) to (100);
    create table private.auditoria (nome text, detalhe json);
    create table auth.users (id uuid, nome text);
    create table storage.buckets (id text primary key, public boolean not null);
    create table storage.objects (id uuid primary key, bucket_id text references storage.buckets, name text,
      version text, metadata jsonb);
    insert into public.clientes (nome) values ('Cliente fictício');
    select setval('public.clientes_id_seq', 41, false);
    insert into public.ordens_servico values (1,1,'ROL fictício');
    insert into private.auditoria values ('trilha fictícia', '{"a":1,"a":2}'), ('trilha fictícia', '{"a":1,"a":2}');
    insert into auth.users values ('00000000-0000-4000-8000-000000000004', 'usuário de teste');
    insert into storage.buckets values ('order-attachments', false), ('delivery-evidence', false), ('public-assets', true);
    ${assets.map(asset => `insert into storage.objects values ('${asset.id}', '${asset.bucket}', '${asset.name}', 'v1',
      '{"size":${Buffer.byteLength(asset.data)},"eTag":"fixture-tag"}');`).join("\n")}
  `);
  sql(previous, previousDb, "create table public.marcador (valor text); insert into public.marcador values ('banco anterior');");
  console.log(sql(target, "postgres", "show server_version"));
  await new Promise((resolve, reject) => {
    storage.once("error", reject);
    storage.listen(0, "127.0.0.1", resolve);
  });

  const config = {
    ...postgresEnv, ANJOLAV_SOURCE_SOCKET: source, ANJOLAV_SOURCE_PORT: String(port),
    ANJOLAV_SOURCE_USER: user, ANJOLAV_SOURCE_DATABASE: sourceDb,
    ANJOLAV_PREVIOUS_SOCKET: previous, ANJOLAV_PREVIOUS_PORT: String(port), ANJOLAV_PREVIOUS_USER: user,
    ANJOLAV_CANDIDATE_SOCKET: target, ANJOLAV_CANDIDATE_PORT: String(port), ANJOLAV_CANDIDATE_USER: user,
    ANJOLAV_STORAGE_URL: `http://127.0.0.1:${storage.address().port}`, ANJOLAV_STORAGE_BACKUP_KEY: "chave-ficticia",
  };
  const artifact = (name, file) => path.join(root, name, file);
  const load = async (name, file) => JSON.parse(await readFile(artifact(name, file), "utf8"));
  const attempt = (name, { candidate = candidateName(name), env = {}, args = ["--ensaio-local", "--gravacoes-suspensas"] } = {}) =>
    exec(process.execPath, [procedure, ...args, path.join(root, name), candidate], { env: { ...config, ...env } });

  let reads = 0;
  handler = object => { reads++; return object.data; };
  await attempt("ok");
  const proof = await load("ok", "verified.json");
  assert.deepEqual([proof.status, proof.tables, proof.sequences, proof.buckets, proof.files], ["dados_verificados", 7, 1, 3, 3]);
  assert.equal(reads, 6);
  const fileManifest = await load("ok", "storage.json");
  const hash = bytes => createHash("sha256").update(bytes).digest("hex");
  assert.equal(fileManifest.sourceDumpSha256, hash(await readFile(artifact("ok", "source.dump"))));
  assert.equal(proof.previousDumpSha256, hash(await readFile(artifact("ok", "previous.dump"))));
  const checksums = [];
  for (const [i, file] of fileManifest.objects.entries()) {
    const bytes = await readFile(artifact("ok", file.file));
    assert.equal(bytes.toString("utf8"), assets[i].data);
    assert.equal(hash(bytes), file.sha256);
    checksums.push(`${file.sha256}  ${file.file}\n`);
  }
  assert.equal(await readFile(artifact("ok", "files.sha256"), "utf8"), checksums.join(""));
  assert.equal(sql(target, candidateName("ok"), "select last_value || '/' || is_called::text from clientes_id_seq"), "41/false");
  assert.equal(sql(target, candidateName("ok"), "select nome from auth.users"), "usuário de teste");
  assert.equal(sql(target, candidateName("ok"), "select to_regnamespace('vault') is null"), "t");
  console.log("OK captura e restauração, 7 tabelas, 1 sequência, 3 buckets, 3 arquivos, 6 GET");

  await assert.rejects(attempt("sem_pausa", { args: ["--ensaio-local", "--outra-flag"] }), /--gravacoes-suspensas/);
  await assert.rejects(attempt("ok"), /diretório da execução já existe/);
  await assert.rejects(attempt("mesmo_banco", { candidate: candidateName("ok") }), /candidato já existe/);
  await assert.rejects(attempt("nome_real", { candidate: previousDb }), /anjolav_main_candidato_ID/);
  await assert.rejects(attempt("socket_real", { env: { ANJOLAV_CANDIDATE_SOCKET: previous } }), /sockets .* distintos/);
  assert.deepEqual(await load("ok", "verified.json"), proof);
  console.log("OK recusa sem pausa, colisões e tentativa de usar o banco anterior como destino");

  reads = 0;
  handler = object => ++reads === 4 ? "x" + object.data.slice(1) : object.data;
  await assert.rejects(attempt("arquivo_diverge"), /SHA-256 de arquivo divergente/);
  await assert.rejects(load("arquivo_diverge", "verified.json"), { code: "ENOENT" });
  console.log("OK recusa alteração nos bytes com tamanho e ETag iguais");

  reads = 0;
  handler = object => {
    if (++reads === 4) sql(source, sourceDb, `update auth.users set nome='outra conta';
      update private.auditoria set detalhe='{"a":2}';
      select setval('public.clientes_id_seq',42,true)`);
    return object.data;
  };
  await assert.rejects(attempt("dados_divergem"), /dados ou as sequências divergem/);
  const diff = await load("dados_divergem", "comparison.json");
  assert.deepEqual(diff.differences, [
    { table: "auth.users", reason: "rows_differ", sourceRows: 1, destinationRows: 1 },
    { table: "private.auditoria", reason: "rows_differ", sourceRows: 2, destinationRows: 2 },
  ]);
  assert.deepEqual(diff.sequenceDifferences, ["public.clientes_id_seq"]);
  await assert.rejects(load("dados_divergem", "verified.json"), { code: "ENOENT" });
  console.log("OK recusa mudança na mesma contagem de Auth, JSON e sequência");

  sql(source, sourceDb, "insert into vault.secrets values ('fixture')");
  await assert.rejects(attempt("vault_populado"), /schema incompatível contém dados/);
  assert.equal(sql(target, "postgres", `select count(*) from pg_database where datname='${candidateName("vault_populado")}'`), "0");
  console.log("OK recusa omissão de schema incompatível com dados");

  assert.equal(sql(previous, previousDb, "select valor from public.marcador"), "banco anterior");
  sql(target, "postgres", "create database backup_verify template template0");
  run("pg_restore", ["-w", "-h", target, "-p", String(port), "-U", user, "-d", "backup_verify",
    "--exit-on-error", "--single-transaction", artifact("ok", "previous.dump")]);
  assert.equal(sql(target, "backup_verify", "select valor from public.marcador"), "banco anterior");
  console.log("OK banco anterior preservado e backup restaurado em outro banco");
} catch (error) {
  console.error(error);
  for (const name of ["ok", "arquivo_diverge", "dados_divergem", "vault_populado"]) {
    const log = await readFile(artifactForError(name), "utf8").catch(() => "");
    if (log) console.error(name, log);
  }
  process.exitCode = 1;
} finally {
  storage.closeAllConnections();
  storage.close();
  for (const data of started.reverse()) run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
  await rm(root, { recursive: true });
}

function artifactForError(name) {
  return path.join(root, name, "commands.log");
}
