import fs from "node:fs";
import path from "node:path";

function fail(message) {
  throw new Error(`Configuração da API inválida: ${message}`);
}

function integer(value, fallback, { min, max, name }) {
  const candidate = value === undefined || value === "" ? fallback : Number.parseInt(value, 10);
  if (!Number.isInteger(candidate) || candidate < min || candidate > max) {
    fail(`${name} deve estar entre ${min} e ${max}.`);
  }
  return candidate;
}

function boolean(value, fallback, name) {
  if (value === undefined || value === "") return fallback;
  if (["1", "true", "yes"].includes(value.toLowerCase())) return true;
  if (["0", "false", "no"].includes(value.toLowerCase())) return false;
  fail(`${name} deve ser true ou false.`);
}

function secretFromEnvironment(environment, name) {
  const inline = environment[name]?.trim();
  const path = environment[`${name}_FILE`]?.trim();
  if (inline && path) fail(`${name} e ${name}_FILE não podem ser usados ao mesmo tempo.`);
  if (inline) return inline;
  if (!path) return null;

  try {
    const secret = fs.readFileSync(path, "utf8").trim();
    if (!secret) fail(`${name}_FILE está vazio.`);
    return secret;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Configuração")) throw error;
    fail(`${name}_FILE não pôde ser lido.`);
  }
}

function requiredSecret(environment, name, minLength = 32) {
  const value = secretFromEnvironment(environment, name);
  if (!value || value.length < minLength) fail(`${name} deve ter ao menos ${minLength} caracteres.`);
  return value;
}

function origin(value, name) {
  try {
    const parsed = new URL(value);
    if (!["https:", "http:"].includes(parsed.protocol)) fail(`${name} precisa usar HTTP ou HTTPS.`);
    return parsed.origin;
  } catch {
    fail(`${name} não é uma URL válida.`);
  }
}

function originSet(value, fallback) {
  const raw = value?.trim() || fallback;
  if (!raw) fail("CORS_ORIGINS ou APP_ORIGIN deve ser informado.");
  return new Set(raw.split(",").map((item) => origin(item.trim(), "CORS_ORIGINS")));
}

export function loadConfig(environment = process.env) {
  const appEnvironment = (environment.ANJOLAV_APP_ENV || environment.NODE_ENV || "development").trim().toLowerCase();
  if (!["development", "test", "production"].includes(appEnvironment)) {
    fail("ANJOLAV_APP_ENV deve ser development, test ou production.");
  }

  const supplierDirectoryEnabled = boolean(environment.ANJOLAV_SUPPLIER_DIRECTORY_ENABLED, false, "ANJOLAV_SUPPLIER_DIRECTORY_ENABLED");
  if (supplierDirectoryEnabled && appEnvironment !== "development") fail("Consulta de fornecedores é exclusiva de development.");
  const adminFinanceSettingsEnabled = boolean(environment.ANJOLAV_ADMIN_FINANCE_SETTINGS_ENABLED, false, "ANJOLAV_ADMIN_FINANCE_SETTINGS_ENABLED");
  if (adminFinanceSettingsEnabled && appEnvironment !== "development") fail("Configurações financeiras próprias exigem development.");

  const stockEnabled = boolean(environment.ANJOLAV_STOCK_ENABLED, false, "ANJOLAV_STOCK_ENABLED");
  if (stockEnabled && appEnvironment === "production") fail("O estoque em migração não está habilitado para produção.");

  const industrialBillingEnabled = boolean(environment.ANJOLAV_INDUSTRIAL_BILLING_ENABLED, false, "ANJOLAV_INDUSTRIAL_BILLING_ENABLED");
  if (industrialBillingEnabled && appEnvironment === "production") fail("O faturamento industrial em migração não está habilitado para produção.");

  const pdvEnabled = boolean(environment.ANJOLAV_PDV_ENABLED, false, "ANJOLAV_PDV_ENABLED");
  if (pdvEnabled && appEnvironment === "production") fail("O PDV em migração não está habilitado para produção.");
  const employeeManageEnabled = boolean(environment.ANJOLAV_EMPLOYEE_MANAGE_ENABLED, false, "ANJOLAV_EMPLOYEE_MANAGE_ENABLED");
  if (employeeManageEnabled && appEnvironment !== "development") fail("Gestão própria de funcionários exige development.");
  const pdvFinancialReadsEnabled = boolean(environment.ANJOLAV_PDV_FINANCIAL_READS_ENABLED, false, "ANJOLAV_PDV_FINANCIAL_READS_ENABLED");
  if (pdvFinancialReadsEnabled && (!pdvEnabled || appEnvironment !== "development")) fail("As consultas financeiras do PDV exigem PDV habilitado em development.");
  const pdvDomesticReceiptEnabled = boolean(environment.ANJOLAV_PDV_DOMESTIC_RECEIPT_ENABLED, false, "ANJOLAV_PDV_DOMESTIC_RECEIPT_ENABLED");
  if (pdvDomesticReceiptEnabled && (!pdvEnabled || appEnvironment !== "development")) fail("Recebimento doméstico experimental exige PDV habilitado em development.");
  const pdvPositionsEnabled = boolean(environment.ANJOLAV_PDV_POSITIONS_ENABLED, false, "ANJOLAV_PDV_POSITIONS_ENABLED");
  if (pdvPositionsEnabled && (!pdvEnabled || appEnvironment !== "development")) fail("Posições experimentais exigem PDV habilitado em development.");
  const pdvCapacityReadEnabled = boolean(environment.ANJOLAV_PDV_CAPACITY_READ_ENABLED, false, "ANJOLAV_PDV_CAPACITY_READ_ENABLED");
  if (pdvCapacityReadEnabled && (!pdvEnabled || appEnvironment !== "development")) fail("A consulta de capacidade exige PDV habilitado em development.");
  const pdvOfflineEnabled = boolean(environment.ANJOLAV_PDV_OFFLINE_ENABLED, false, "ANJOLAV_PDV_OFFLINE_ENABLED");
  if (pdvOfflineEnabled && (!pdvEnabled || appEnvironment !== "development")) fail("A fila PDV exige PDV habilitado em development.");
  const adminActivationEnabled = boolean(environment.ANJOLAV_ADMIN_ACTIVATION_ENABLED, false, "ANJOLAV_ADMIN_ACTIVATION_ENABLED");
  if (adminActivationEnabled && appEnvironment === "production") fail("Ativação administrativa ainda não está habilitada em produção.");

  const productionFlowEnabled = boolean(environment.ANJOLAV_PRODUCTION_FLOW_ENABLED, false, "ANJOLAV_PRODUCTION_FLOW_ENABLED");
  if (productionFlowEnabled && appEnvironment !== "development") fail("A API de produção da lavanderia é exclusiva de development.");

  const customerDetailsEnabled = boolean(environment.ANJOLAV_CUSTOMER_DETAILS_ENABLED, false, "ANJOLAV_CUSTOMER_DETAILS_ENABLED");
  if (customerDetailsEnabled && appEnvironment === "production") fail("Detalhes de clientes em migração não estão habilitados para produção.");
  const customerWriteEnabled = boolean(environment.ANJOLAV_CUSTOMER_WRITE_ENABLED, false, "ANJOLAV_CUSTOMER_WRITE_ENABLED");
  if (customerWriteEnabled && appEnvironment !== "development") fail("Escrita de clientes é exclusiva de development.");

  const agendaReadEnabled = boolean(environment.ANJOLAV_AGENDA_READ_ENABLED, false, "ANJOLAV_AGENDA_READ_ENABLED");
  if (agendaReadEnabled && appEnvironment !== "development") fail("A consulta própria da agenda exige development.");

  const agendaWriteEnabled = boolean(environment.ANJOLAV_AGENDA_WRITE_ENABLED, false, "ANJOLAV_AGENDA_WRITE_ENABLED");
  if (agendaWriteEnabled && (appEnvironment !== "development" || !agendaReadEnabled)) fail("Escrita da agenda exige consulta habilitada em development.");

  const catalogWriteEnabled = boolean(environment.ANJOLAV_CATALOG_WRITE_ENABLED, false, "ANJOLAV_CATALOG_WRITE_ENABLED");
  if (catalogWriteEnabled && appEnvironment !== "development") fail("Escrita de catálogo é exclusiva de development.");
  const catalogReadEnabled = boolean(environment.ANJOLAV_CATALOG_READ_ENABLED, false, "ANJOLAV_CATALOG_READ_ENABLED");
  if (catalogReadEnabled && appEnvironment === "production") fail("O catálogo em migração não está habilitado para produção.");

  const publicAssetsEnabled = boolean(environment.ANJOLAV_PUBLIC_ASSETS_ENABLED, false, "ANJOLAV_PUBLIC_ASSETS_ENABLED");
  const publicAssetsDirectory = environment.ANJOLAV_PUBLIC_ASSETS_DIR?.trim() || null;
  const publicAssetsManifest = environment.ANJOLAV_PUBLIC_ASSETS_MANIFEST?.trim() || null;
  const publicAssetsLegacyOrigin = environment.ANJOLAV_PUBLIC_ASSETS_LEGACY_ORIGIN?.trim() || null;
  if (publicAssetsEnabled) {
    let legacy;
    try { legacy = new URL(publicAssetsLegacyOrigin); } catch { fail("Origem legada dos ativos inválida."); }
    if (appEnvironment !== "development" || !publicAssetsDirectory || !publicAssetsManifest ||
        !path.isAbsolute(publicAssetsDirectory) || !path.isAbsolute(publicAssetsManifest) ||
        publicAssetsDirectory.includes("\0") || publicAssetsManifest.includes("\0") ||
        legacy.protocol !== "https:" || !/^[a-z0-9-]+\.supabase\.co$/.test(legacy.hostname) ||
        legacy.origin !== publicAssetsLegacyOrigin || legacy.username || legacy.password || legacy.pathname !== "/" || legacy.search || legacy.hash) {
      fail("Ativos públicos exigem DEV, caminhos absolutos e origem legada explícita.");
    }
  }

  // Optional and explicitly restricted to non-production environments.
  const privateFilesEnabled = boolean(environment.ANJOLAV_PRIVATE_FILES_ENABLED, false, "ANJOLAV_PRIVATE_FILES_ENABLED");
  const devDbAttachmentsEnabled = boolean(environment.ANJOLAV_DEV_DB_ATTACHMENTS_ENABLED, false, "ANJOLAV_DEV_DB_ATTACHMENTS_ENABLED");
  if (devDbAttachmentsEnabled && (!privateFilesEnabled || appEnvironment !== "development")) fail("Anexos PostgreSQL exigem arquivos DEV habilitados.");
  const privateFilesHttpsProxyEnabled = boolean(environment.ANJOLAV_PRIVATE_FILES_HTTPS_PROXY_ENABLED, false, "ANJOLAV_PRIVATE_FILES_HTTPS_PROXY_ENABLED");
  const privateFilesHttpsProxyRequired = boolean(environment.ANJOLAV_PRIVATE_FILES_HTTPS_PROXY_REQUIRED, false, "ANJOLAV_PRIVATE_FILES_HTTPS_PROXY_REQUIRED");
  if (privateFilesHttpsProxyRequired && !privateFilesHttpsProxyEnabled) fail("O override HTTPS de anexos exige opt-in explícito.");
  const privateFilesDirectory = environment.ANJOLAV_PRIVATE_FILES_DIR?.trim() || null;
  const privateFilesManifest = environment.ANJOLAV_PRIVATE_FILES_MANIFEST?.trim() || null;
  if ((privateFilesEnabled && (!privateFilesDirectory || !privateFilesManifest || appEnvironment === "production")) ||
      (privateFilesDirectory && (appEnvironment === "production" ||
      !path.isAbsolute(privateFilesDirectory) || privateFilesDirectory.includes("\0"))) ||
      (privateFilesManifest && (appEnvironment === "production" ||
      !path.isAbsolute(privateFilesManifest) || privateFilesManifest.includes("\0")))) {
    fail("Arquivos privados exigem caminhos absolutos e ambiente não produtivo.");
  }

  const databaseUrl = requiredSecret(environment, "DATABASE_URL", 24);
  if (!/^postgres(?:ql)?:\/\//i.test(databaseUrl)) fail("DATABASE_URL deve usar PostgreSQL.");

  const appOrigin = origin(environment.APP_ORIGIN || "http://localhost:5173", "APP_ORIGIN");
  let adminActivationPage = null;
  if (adminActivationEnabled) {
    try {
      const page = new URL(environment.ANJOLAV_ADMIN_ACTIVATION_PAGE_URL);
      const local = page.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(page.hostname);
      if ((page.protocol !== "https:" && !local) || page.origin !== appOrigin || page.username || page.password || page.search || page.hash) throw new Error();
      adminActivationPage = page.href;
    } catch { fail("ANJOLAV_ADMIN_ACTIVATION_PAGE_URL deve ser da origem do app, HTTPS ou localhost, sem query/fragmento."); }
  }
  const cookieSecure = boolean(environment.COOKIE_SECURE, appEnvironment === "production", "COOKIE_SECURE");
  if (appEnvironment === "production" && !cookieSecure) fail("produção exige COOKIE_SECURE=true.");
  if (cookieSecure && appOrigin.startsWith("http://")) fail("COOKIE_SECURE exige APP_ORIGIN HTTPS.");
  const corsOrigins = originSet(environment.CORS_ORIGINS, appOrigin);
  const trustProxy = boolean(environment.TRUST_PROXY, false, "TRUST_PROXY");
  if (privateFilesHttpsProxyEnabled) {
    const devOrigin = "https://dev.anjolav.wfdigital.com.br";
    // Normalization must not make a path, extra origin, or credentials acceptable.
    if (!privateFilesEnabled || appEnvironment !== "development" || trustProxy || !cookieSecure ||
        environment.APP_ORIGIN !== devOrigin || environment.CORS_ORIGINS !== devOrigin ||
        appOrigin !== devOrigin || corsOrigins.size !== 1 || !corsOrigins.has(devOrigin) ||
        (environment.AUTH_TOKEN_DELIVERY || "disabled").trim().toLowerCase() !== "disabled") {
      fail("Proxy de anexos exige DEV, origens HTTPS exatas, cookie seguro, arquivos ativos e TRUST_PROXY=false.");
    }
  } else if (privateFilesEnabled) {
    const localHttp = (value) => {
      const candidate = new URL(value);
      return candidate.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(candidate.hostname);
    };
    if (trustProxy || !localHttp(appOrigin) || [...corsOrigins].some((value) => !localHttp(value))) {
      fail("Arquivos privados exigem origens HTTP locais e TRUST_PROXY=false.");
    }
  }

  const mfaEncryptionKey = Buffer.from(requiredSecret(environment, "MFA_ENCRYPTION_KEY", 43), "base64");
  if (mfaEncryptionKey.length !== 32) fail("MFA_ENCRYPTION_KEY deve ser uma chave Base64 de 32 bytes.");

  const deliveryMode = (environment.AUTH_TOKEN_DELIVERY || "disabled").trim().toLowerCase();
  if (!["disabled", "console"].includes(deliveryMode)) {
    fail("AUTH_TOKEN_DELIVERY deve ser disabled ou console.");
  }
  if (appEnvironment === "production" && deliveryMode === "console") {
    fail("produção não permite AUTH_TOKEN_DELIVERY=console.");
  }

  return Object.freeze({
    appEnvironment,
    appOrigin,
    adminActivationEnabled,
    adminFinanceSettingsEnabled,
    adminActivationPage,
    agendaReadEnabled,
    agendaWriteEnabled,
    catalogReadEnabled,
    catalogWriteEnabled,
    customerDetailsEnabled,
    customerWriteEnabled,
    industrialBillingEnabled,
    pdvEnabled,
    employeeManageEnabled,
    pdvOfflineEnabled,
    pdvDomesticReceiptEnabled,
    pdvPositionsEnabled,
    pdvFinancialReadsEnabled,
    pdvCapacityReadEnabled,
    stockEnabled,
    supplierDirectoryEnabled,
    productionFlowEnabled,
    authTokenDelivery: deliveryMode,
    authTokenPepper: requiredSecret(environment, "AUTH_TOKEN_PEPPER"),
    cookieSecure,
    corsOrigins,
    databaseSsl: boolean(environment.DATABASE_SSL, false, "DATABASE_SSL"),
    databaseUrl,
    dbPoolMax: integer(environment.DB_POOL_MAX, 8, { min: 1, max: 24, name: "DB_POOL_MAX" }),
    dbStatementTimeoutMs: integer(environment.DB_STATEMENT_TIMEOUT_MS, 8_000, { min: 500, max: 60_000, name: "DB_STATEMENT_TIMEOUT_MS" }),
    dbLockTimeoutMs: integer(environment.DB_LOCK_TIMEOUT_MS, 2_000, { min: 100, max: 30_000, name: "DB_LOCK_TIMEOUT_MS" }),
    jwtAccessSecret: requiredSecret(environment, "JWT_ACCESS_SECRET"),
    mfaEncryptionKey,
    privateFilesDirectory,
    privateFilesManifest,
    privateFilesEnabled,
    privateFilesHttpsProxyEnabled,
    publicAssetsEnabled,
    publicAssetsDirectory,
    publicAssetsManifest,
    publicAssetsLegacyOrigin,
    devDbAttachmentsEnabled,
    port: integer(environment.PORT, 8080, { min: 1, max: 65_535, name: "PORT" }),
    refreshTokenPepper: requiredSecret(environment, "REFRESH_TOKEN_PEPPER"),
    requestBodyLimitBytes: integer(environment.REQUEST_BODY_LIMIT_BYTES, 65_536, { min: 1_024, max: 1_048_576, name: "REQUEST_BODY_LIMIT_BYTES" }),
    requestTimeoutMs: integer(environment.REQUEST_TIMEOUT_MS, 15_000, { min: 1_000, max: 60_000, name: "REQUEST_TIMEOUT_MS" }),
    trustProxy,
  });
}
