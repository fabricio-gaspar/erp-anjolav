#!/usr/bin/env node

import process from "node:process";
import { createAuthService } from "../src/auth-service.mjs";
import { loadConfig } from "../src/config.mjs";
import { createPool } from "../src/database.mjs";

function option(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? null : process.argv[index + 1] || null;
}

const login = option("--login");
const issuedBy = option("--issued-by") || "manual";
if (!login || process.argv.includes("--help")) {
  console.error("Uso: node services/core-api/scripts/issue-activation-token.mjs --login email-ou-login [--issued-by operador]");
  process.exit(process.argv.includes("--help") ? 0 : 1);
}

const config = loadConfig();
const pool = createPool(config);
const service = createAuthService({ pool, config });

try {
  const token = await service.issueActivationToken({ login, issuedBy });
  console.log(`Conta: ${token.email}`);
  console.log(`Expira em: ${new Date(Date.now() + token.expiresInSeconds * 1_000).toISOString()}`);
  console.log(`Link de ativação (entregue apenas ao titular): ${config.appOrigin}/ativar-conta?token=${token.token}`);
} finally {
  await pool.end();
}
