import process from "node:process";
import { createAuthService } from "./auth-service.mjs";
import { loadConfig } from "./config.mjs";
import { createStockService } from "./stock-service.mjs";
import { createIndustrialBillingService } from "./industrial-billing-service.mjs";
import { createPdvService } from "./pdv-service.mjs";
import { createProductionService } from "./production-service.mjs";
import { createCustomerDetailService } from "./customer-detail-service.mjs";
import { createCustomerService } from "./customer-service.mjs";
import { createCatalogService } from "./catalog-service.mjs";
import { createFileService } from "./file-service.mjs";
import { createReadOnlyObjectStore } from "./object-store.mjs";
import { loadPrivateFileCatalog } from "./private-file-catalog.mjs";
import { createPool } from "./database.mjs";
import { createApiServer } from "./http.mjs";

const config = loadConfig();
const pool = createPool(config);
const auth = createAuthService({ pool, config });
const customers = createCustomerService({ authService: auth });
const customerDetails = config.customerDetailsEnabled ? createCustomerDetailService({ authService: auth }) : null;
const stock = config.stockEnabled ? createStockService({ authService: auth }) : null;
const industrialBilling = config.industrialBillingEnabled ? createIndustrialBillingService({ authService: auth }) : null;
const pdv = config.pdvEnabled ? createPdvService({ authService: auth }) : null;
const production = config.productionFlowEnabled ? createProductionService({ authService: auth }) : null;
const catalog = config.catalogReadEnabled ? createCatalogService({ authService: auth }) : null;
// Fail startup if an explicitly enabled private store is unsafe or unavailable.
const files = config.privateFilesEnabled
  ? createFileService({ authService: auth, catalog: await loadPrivateFileCatalog({ manifestPath: config.privateFilesManifest }),
    objectStore: await createReadOnlyObjectStore({
      directory: config.privateFilesDirectory, maxObjectBytes: 8 * 1024 * 1024,
    }) })
  : null;
const server = createApiServer({ auth, customers, customerDetails, pdv, production, catalog, files, stock, industrialBilling, config, pool });

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

try {
  await pool.query("select 1");
} catch (error) {
  console.error("api_startup_database_unavailable", { code: error?.code, message: error?.message });
  await pool.end().catch(() => undefined);
  process.exit(1);
}

// Enabled private-file integration is intentionally confined to local HTTP.
server.listen(config.port, config.privateFilesEnabled ? "127.0.0.1" : "0.0.0.0", () => {
  console.info("api_started", { environment: config.appEnvironment, port: config.port, poolMax: config.dbPoolMax });
});

async function shutdown(signal) {
  console.info("api_shutdown", { signal });
  server.close(async () => {
    await pool.end().catch(() => undefined);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 15_000).unref();
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
