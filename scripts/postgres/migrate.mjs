#!/usr/bin/env node

import crypto from "node:crypto";
import console from "node:console";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;
const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDirectory, "..", "..");
const migrationsDirectory = path.join(root, "database", "postgres", "migrations");
const migrationPattern = /^(?<version>\d{14})_(?<name>[a-z0-9]+(?:[a-z0-9_-]*[a-z0-9]+)?)\.sql$/;
const advisoryLockKey = "829461253746";

export function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function parseArguments(argv) {
  const options = {
    allowMain: false,
    check: false,
    dryRun: false,
  };

  for (const argument of argv) {
    if (argument === "--allow-main") options.allowMain = true;
    else if (argument === "--check") options.check = true;
    else if (argument === "--dry-run") options.dryRun = true;
    else if (argument === "--help" || argument === "-h") options.help = true;
    else throw new Error(`Argumento desconhecido: ${argument}`);
  }

  return options;
}

export function loadMigrations(directory = migrationsDirectory) {
  if (!fs.existsSync(directory)) {
    throw new Error(`Diretório de migrations ausente: ${directory}`);
  }

  const migrations = fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => {
      const match = entry.name.match(migrationPattern);
      if (!match?.groups) {
        throw new Error(`${entry.name}: use AAAAMMDDHHMMSS_descricao.sql em letras minúsculas.`);
      }

      const sql = fs.readFileSync(path.join(directory, entry.name), "utf8");
      if (!sql.includes("-- AnjoLav PostgreSQL migration")) {
        throw new Error(`${entry.name}: inclua o cabeçalho '-- AnjoLav PostgreSQL migration'.`);
      }

      return {
        checksum: sha256(sql),
        filename: entry.name,
        name: match.groups.name,
        requiresNoTransaction: sql.includes("-- anjolav: nontransactional-reviewed"),
        sql,
        version: match.groups.version,
      };
    })
    .sort((left, right) => left.version.localeCompare(right.version));

  const seenVersions = new Set();
  for (const migration of migrations) {
    if (seenVersions.has(migration.version)) {
      throw new Error(`Migration duplicada: ${migration.version}`);
    }
    seenVersions.add(migration.version);
  }

  return migrations;
}

function printHelp() {
  console.log(`Uso: npm run db:migrate -- [--check] [--dry-run] [--allow-main]

Variáveis obrigatórias:
  DATABASE_URL                 conexão PostgreSQL do dono do schema (somente servidor)
  ANJOLAV_DATABASE_ENV         dev ou main

Proteção MAIN:
  --allow-main                 confirmação explícita de destino MAIN
  ANJOLAV_PROMOTION_RELEASE_SHA SHA completo do commit aprovado para a promoção

O comando bloqueia concorrência, registra SHA-256 de cada migration e falha se
o arquivo versionado não corresponder ao que já foi aplicado.`);
}

function requireEnvironment(options) {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const environment = process.env.ANJOLAV_DATABASE_ENV?.trim().toLowerCase();
  const actor = process.env.ANJOLAV_MIGRATION_ACTOR?.trim() || "manual";
  const releaseSha = process.env.ANJOLAV_PROMOTION_RELEASE_SHA?.trim() || null;

  if (!databaseUrl || !/^postgres(?:ql)?:\/\//i.test(databaseUrl)) {
    throw new Error("DATABASE_URL deve conter uma conexão PostgreSQL válida e ficar somente no servidor.");
  }
  if (environment !== "dev" && environment !== "main") {
    throw new Error("ANJOLAV_DATABASE_ENV deve ser 'dev' ou 'main'.");
  }
  if (environment === "main") {
    if (!options.allowMain) {
      throw new Error("MAIN bloqueado: use --allow-main somente após a aprovação de produção.");
    }
    if (!/^[0-9a-f]{40,64}$/i.test(releaseSha || "")) {
      throw new Error("MAIN bloqueado: informe ANJOLAV_PROMOTION_RELEASE_SHA com o SHA completo aprovado.");
    }
    if (process.env.GITHUB_SHA && process.env.GITHUB_SHA !== releaseSha) {
      throw new Error("MAIN bloqueado: GITHUB_SHA não corresponde ao SHA de promoção aprovado.");
    }
  }

  return { actor, databaseUrl, environment, releaseSha };
}

async function ensureHistoryTable(client) {
  await client.query(`
    create table if not exists public.anjolav_schema_migrations (
      version char(14) primary key,
      name text not null,
      checksum_sha256 char(64) not null,
      applied_at timestamptz not null default now(),
      applied_by text not null,
      applied_environment text not null check (applied_environment in ('dev', 'main')),
      release_sha text null
    );
    revoke all on table public.anjolav_schema_migrations from public;
  `);
}

async function appliedMigrations(client) {
  const { rows } = await client.query(`
    select version, name, checksum_sha256, applied_environment, release_sha
    from public.anjolav_schema_migrations
    order by version asc
  `);
  return new Map(rows.map((row) => [row.version.trim(), row]));
}

function verifyHistory({ applied, migrations }) {
  const versioned = new Map(migrations.map((migration) => [migration.version, migration]));

  for (const [version, record] of applied) {
    const migration = versioned.get(version);
    if (!migration) {
      throw new Error(`A base contém migration ${version} que não existe neste código. Interrompido para evitar divergência.`);
    }
    if (record.checksum_sha256.trim() !== migration.checksum) {
      throw new Error(`Checksum divergente na migration ${migration.filename}. Nunca reescreva uma migration aplicada.`);
    }
  }
}

async function applyMigration(client, migration, context) {
  const insert = async () => {
    await client.query(
      `insert into public.anjolav_schema_migrations
        (version, name, checksum_sha256, applied_by, applied_environment, release_sha)
       values ($1, $2, $3, $4, $5, $6)`,
      [migration.version, migration.name, migration.checksum, context.actor, context.environment, context.releaseSha],
    );
  };

  if (migration.requiresNoTransaction) {
    await client.query(migration.sql);
    await insert();
    return;
  }

  await client.query("begin");
  try {
    await client.query("set local lock_timeout = '5s'");
    await client.query("set local statement_timeout = '60s'");
    await client.query(migration.sql);
    await insert();
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  }
}

export async function run({ argv = process.argv.slice(2), clientFactory = (connectionString) => new Client({ connectionString }) } = {}) {
  const options = parseArguments(argv);
  if (options.help) {
    printHelp();
    return { code: 0, message: "help" };
  }

  const context = requireEnvironment(options);
  const migrations = loadMigrations();
  const client = clientFactory(context.databaseUrl);
  let lockAcquired = false;

  try {
    await client.connect();
    await client.query("select pg_advisory_lock($1::bigint)", [advisoryLockKey]);
    lockAcquired = true;
    await ensureHistoryTable(client);

    const applied = await appliedMigrations(client);
    verifyHistory({ applied, migrations });
    const pending = migrations.filter((migration) => !applied.has(migration.version));

    if (options.check) {
      if (pending.length > 0) {
        throw new Error(`Base incompleta: ${pending.length} migration(s) pendente(s): ${pending.map((item) => item.filename).join(", ")}`);
      }
      console.log(`Banco ${context.environment} íntegro: ${migrations.length} migration(s) conferida(s).`);
      return { code: 0, pending: 0 };
    }

    if (options.dryRun) {
      console.log(`Simulação ${context.environment}: ${pending.length} migration(s) seria(m) aplicada(s).`);
      for (const migration of pending) console.log(`- ${migration.filename}`);
      return { code: 0, pending: pending.length };
    }

    for (const migration of pending) {
      console.log(`Aplicando ${migration.filename} em ${context.environment}...`);
      await applyMigration(client, migration, context);
    }
    console.log(`Banco ${context.environment} atualizado: ${pending.length} migration(s) aplicada(s).`);
    return { code: 0, pending: pending.length };
  } finally {
    if (lockAcquired) {
      await client.query("select pg_advisory_unlock($1::bigint)", [advisoryLockKey]).catch(() => undefined);
    }
    await client.end().catch(() => undefined);
  }
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  run().catch((error) => {
    console.error(`Migration PostgreSQL interrompida: ${error.message}`);
    process.exitCode = 1;
  });
}
