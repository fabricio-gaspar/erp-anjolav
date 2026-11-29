import assert from "node:assert/strict";
import console from "node:console";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import ts from "typescript";
import { projectPath, readProjectFile } from "./local-checks.mjs";

const types = readProjectFile("src", "integrations", "supabase", "types.ts");
const table = types.split("      pdv_pagamentos: {")[1]?.split("        Relationships:")[0];
assert(table, "Tabela pdv_pagamentos ausente da tipagem");
function columnsOf(kind) {
  const body = table.match(new RegExp(kind + ": \\{([\\s\\S]*?)^        \\}", "m"))?.[1];
  assert(body, `Tipo ${kind} de pdv_pagamentos ausente`);
  return [...body.matchAll(/^ {10}(\w+)\??:/gm)].map((match) => match[1]).sort();
}
const columns = columnsOf("Row");
assert(columns.length > 0);
assert.deepEqual(columnsOf("Insert"), columns);
assert.deepEqual(columnsOf("Update"), columns);

function verifyPublicContract(live) {
  const ast = ts.createSourceFile("types.ts", types, ts.ScriptTarget.Latest, true);
  const database = ast.statements.find(node => ts.isTypeAliasDeclaration(node) && node.name.text === "Database");
  const member = (type, name) => type.members.find(node => node.name.getText(ast) === name)?.type;
  const schema = member(database.type, "public");
  const relations = {};
  for (const section of ["Tables", "Views"]) {
    for (const entry of member(schema, section).members) {
      relations[entry.name.text] = member(entry.type, "Row").members.map(column => column.name.text).sort();
    }
  }
  assert.deepEqual(relations, live.relations, "Tabelas, visões ou colunas divergem do banco publicado");
  for (const entry of member(schema, "Functions").members) {
    const name = entry.name.text;
    const variants = ts.isUnionTypeNode(entry.type) ? entry.type.types : [entry.type];
    const declared = variants.map(variant => {
      const args = member(variant, "Args");
      if (args.kind === ts.SyntaxKind.NeverKeyword) return [];
      assert(ts.isTypeLiteralNode(args), `Argumentos inesperados na tipagem de ${name}`);
      return args.members.map(arg => arg.name.text).sort();
    });
    assert.deepEqual(declared.sort(), live.routines[name]?.toSorted(), `Assinatura divergente da RPC ${name}`);
  }
  console.log(`Contrato publicado: ${Object.keys(relations).length} tabelas/visões e ${member(schema, "Functions").members.length} rotinas verificadas.`);
}

if (process.argv.includes("--release")) {
  const file = process.env.ANJOLAV_PDV_SCHEMA_FILE;
  let live;
  if (file) {
    live = JSON.parse(readFileSync(file, "utf8"));
  } else {
    const token = process.env.SUPABASE_ACCESS_TOKEN;
    assert(token, "Informe ANJOLAV_PDV_SCHEMA_FILE ou uma credencial de leitura para conferir o banco publicado.");
    const response = await globalThis.fetch("https://api.supabase.com/v1/projects/uomhckyqghkcnctbdwvp/database/query/read-only", {
      method: "POST",
      redirect: "error",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: readProjectFile("scripts", "read-payment-schema.sql") }),
      signal: globalThis.AbortSignal.timeout(20_000),
    });
    assert(response.ok, `Falha HTTP ${response.status} ao conferir o banco publicado`);
    const [row] = await response.json();
    live = row.evidence;
  }
  assert.equal(live.project, "uomhckyqghkcnctbdwvp");
  assert.equal(live.table, "public.pdv_pagamentos");
  const age = Date.now() - Date.parse(live.verifiedAt);
  assert(age >= -60_000 && age < 3_600_000, "Consulte novamente o schema do banco para esta publicação.");
  verifyPublicContract(live);
  assert.deepEqual(columns, live.columns.toSorted(), "Tipos de pdv_pagamentos divergem do banco publicado");
}

// Valida as colunas da tabela principal. As projeções de relações pertencem às tabelas relacionadas.
function checkProjection(projection, file) {
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= projection.length; i++) {
    const char = projection[i];
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (depth || (i < projection.length && char !== ",")) continue;
    const field = projection.slice(start, i).trim();
    start = i + 1;
    if (field === "*" || field.includes("(")) continue;
    const name = field.split(/:(?!:)/).at(-1).split("->")[0].trim();
    assert(columns.includes(name), `${file}: pdv_pagamentos.${name} ausente do banco`);
  }
  assert.equal(depth, 0, `${file}: projeção incompleta`);
}

let projections = 0;
function checkFile(file) {
  const source = readFileSync(file, "utf8");
  if (!source.includes("pdv_pagamentos")) return;
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
        && node.expression.name.text === "from" && node.arguments[0]?.text === "pdv_pagamentos") {
      let call = node;
      let verified = false;
      while (ts.isPropertyAccessExpression(call.parent) && ts.isCallExpression(call.parent.parent)) {
        call = call.parent.parent;
        const method = call.expression.name.text;
        if (["update", "upsert", "insert", "delete"].includes(method)) verified = true;
        if (method === "select") {
          const arg = call.arguments[0];
          assert(!arg || ts.isStringLiteralLike(arg), `${file}: use uma projeção verificável`);
          checkProjection(arg?.text ?? "*", file);
          projections++;
          verified = true;
        }
      }
      assert(verified, `${file}: declare a operação na consulta a pdv_pagamentos`);
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
}
function scan(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) scan(path);
    else if (/\.tsx?$/.test(entry.name)) checkFile(path);
  }
}
scan(projectPath("src"));
scan(projectPath("supabase", "functions"));
assert(projections > 0, "Nenhuma leitura de pagamentos verificada");
console.log(`Pagamentos do PDV: ${columns.length} colunas e ${projections} projeções conferidas.`);
