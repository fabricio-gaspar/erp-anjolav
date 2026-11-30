import fs from "node:fs";
import path from "node:path";
import console from "node:console";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDirectory = path.join(root, "database", "postgres", "migrations");
const namePattern = /^(\d{14})_([a-z0-9]+(?:[a-z0-9_-]*[a-z0-9]+)?)\.sql$/;
const destructivePattern = /\b(?:drop\s+(?:table|schema|database|role|type|column)|truncate\s+table|delete\s+from)\b/i;

if (!fs.existsSync(migrationsDirectory)) {
  console.error(`Diretório de migrations PostgreSQL ausente: ${migrationsDirectory}`);
  process.exit(1);
}

const files = fs
  .readdirSync(migrationsDirectory, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
  .map((entry) => entry.name)
  .sort();

const versions = new Set();
const errors = [];

for (const file of files) {
  const match = file.match(namePattern);
  if (!match) {
    errors.push(`${file}: use AAAAMMDDHHMMSS_descricao.sql em letras minúsculas.`);
    continue;
  }

  const version = match[1];
  if (versions.has(version)) {
    errors.push(`${file}: versão duplicada ${version}.`);
  }
  versions.add(version);

  const source = fs.readFileSync(path.join(migrationsDirectory, file), "utf8");
  if (!source.includes("-- AnjoLav PostgreSQL migration")) {
    errors.push(`${file}: inclua o cabeçalho '-- AnjoLav PostgreSQL migration'.`);
  }
  if (destructivePattern.test(source) && !source.includes("-- anjolav: destructive-reviewed")) {
    errors.push(`${file}: operação destrutiva exige o marcador '-- anjolav: destructive-reviewed'.`);
  }
}

if (errors.length > 0) {
  console.error("Contrato de migrations PostgreSQL inválido:\n- " + errors.join("\n- "));
  process.exit(1);
}

console.log(`Contrato PostgreSQL válido: ${files.length} migration(s) versionada(s).`);
