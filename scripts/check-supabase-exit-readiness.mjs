#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import console from "node:console";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const textExtensions = new Set([".css", ".html", ".js", ".json", ".mjs", ".ts", ".tsx"]);

function walk(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) return walk(target);
    return textExtensions.has(path.extname(entry.name)) ? [target] : [];
  });
}

function matchFiles(files, expression) {
  return files.filter((file) => expression.test(fs.readFileSync(file, "utf8")));
}

function relative(files) {
  return files.map((file) => path.relative(root, file).split(path.sep).join("/"));
}

export function collectSupabaseExitBlockers() {
  const frontendFiles = walk(path.join(root, "src"));
  const edgeFiles = walk(path.join(root, "supabase", "functions"));
  const environmentFiles = [".env.example", "frontend.production.env.example"]
    .map((file) => path.join(root, file))
    .filter((file) => fs.existsSync(file));
  const blockers = [];

  const clientImports = matchFiles(frontendFiles, /@supabase\/supabase-js|(?:@\/|\.\.\/).*integrations\/supabase/);
  if (clientImports.length) blockers.push({ label: "SDK ou cliente Supabase no frontend", files: relative(clientImports) });

  const directSdkCalls = matchFiles(frontendFiles, /\bsupabase\.(?:auth|from|rpc|functions|storage|channel)\b/);
  if (directSdkCalls.length) blockers.push({ label: "Chamadas diretas do frontend ao Supabase", files: relative(directSdkCalls) });

  const browserConfiguration = matchFiles(environmentFiles, /VITE_SUPABASE_/);
  if (browserConfiguration.length) blockers.push({ label: "Configuração Supabase exposta ao navegador", files: relative(browserConfiguration) });

  if (edgeFiles.length) blockers.push({ label: "Edge Functions ainda dependentes do Supabase", files: relative(edgeFiles) });

  return blockers;
}

function describe(blocker) {
  const preview = blocker.files.slice(0, 8);
  const suffix = blocker.files.length > preview.length ? ` e mais ${blocker.files.length - preview.length}` : "";
  return `- ${blocker.label}: ${blocker.files.length} arquivo(s)\n  ${preview.join("\n  ")}${suffix}`;
}

const blockers = collectSupabaseExitBlockers();
if (blockers.length) {
  console.error("Promoção PostgreSQL bloqueada: a saída do Supabase ainda não está completa.");
  console.error(blockers.map(describe).join("\n"));
  console.error("Converta os contratos para a API própria, mova Storage e Edge Functions e remova as variáveis VITE_SUPABASE_* antes de promover DEV para MAIN.");
  process.exitCode = 1;
} else {
  console.log("Saída do Supabase concluída: nenhum SDK, configuração de navegador ou Edge Function remanescente foi encontrado.");
}
