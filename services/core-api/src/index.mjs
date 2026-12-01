import { createAdminFinanceSettingsService } from "./admin-finance-settings-service.mjs";
import process from "node:process";
import { lstat, realpath } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createAuthService } from "./auth-service.mjs";
import { loadConfig } from "./config.mjs";
import { createSupplierDirectoryService } from "./supplier-directory-service.mjs";
import { createStockService } from "./stock-service.mjs";
import { createIndustrialBillingService } from "./industrial-billing-service.mjs";
import { createPdvService } from "./pdv-service.mjs";
import { createEmployeeService } from "./employee-service.mjs";
import { createProductionService } from "./production-service.mjs";
import { createCustomerDetailService } from "./customer-detail-service.mjs";
import { createCustomerWriteService } from "./customer-write-service.mjs";
import { createCustomerService } from "./customer-service.mjs";
import { createAgendaWriteService } from "./agenda-write-service.mjs";
import { createAgendaService } from "./agenda-service.mjs";
import { createCatalogService } from "./catalog-service.mjs";
import { createCatalogWriteService } from "./catalog-write-service.mjs";
import { createFileService } from "./file-service.mjs";
import { createDevAttachmentService } from "./dev-attachment-service.mjs";
import { createPublicAssetService, loadPublicAssetCatalog } from "./public-asset-service.mjs";
import { createReadOnlyObjectStore } from "./object-store.mjs";
import { loadPrivateFileCatalog } from "./private-file-catalog.mjs";
import { createPool } from "./database.mjs";
import { createApiServer } from "./http.mjs";

const config = loadConfig();
const pool = createPool(config);
const auth = createAuthService({ pool, config });
const customers = createCustomerService({ authService: auth });
const customerDetails = config.customerDetailsEnabled ? createCustomerDetailService({ authService: auth }) : null;
const customerWrites = config.customerWriteEnabled ? createCustomerWriteService({ authService: auth }) : null;
const suppliers = config.supplierDirectoryEnabled ? createSupplierDirectoryService({ authService: auth }) : null;
const adminFinanceSettings = config.adminFinanceSettingsEnabled ? createAdminFinanceSettingsService({ authService: auth }) : null;
const stock = config.stockEnabled ? createStockService({ authService: auth }) : null;
const industrialBilling = config.industrialBillingEnabled ? createIndustrialBillingService({ authService: auth }) : null;
const pdv = config.pdvEnabled ? createPdvService({ authService: auth, offlineEnabled: config.pdvOfflineEnabled, financialReadsEnabled: config.pdvFinancialReadsEnabled, domesticReceiptEnabled: config.pdvDomesticReceiptEnabled, positionsEnabled: config.pdvPositionsEnabled, capacityReadEnabled: config.pdvCapacityReadEnabled }) : null;
const employees = config.employeeManageEnabled ? createEmployeeService({ authService: auth }) : null;
const production = config.productionFlowEnabled ? createProductionService({ authService: auth }) : null;
const agenda = config.agendaReadEnabled ? createAgendaService({ authService: auth }) : null;
const agendaWrites = config.agendaWriteEnabled ? createAgendaWriteService({ authService: auth }) : null;
const catalog = config.catalogReadEnabled ? createCatalogService({ authService: auth }) : null;
const catalogWrites = config.catalogWriteEnabled ? createCatalogWriteService({ authService: auth }) : null;
// Fail startup if an explicitly enabled private store is unsafe or unavailable.
const files = config.privateFilesEnabled
  ? createFileService({ authService: auth, catalog: await loadPrivateFileCatalog({ manifestPath: config.privateFilesManifest }),
    objectStore: await createReadOnlyObjectStore({
      directory: config.privateFilesDirectory, maxObjectBytes: 8 * 1024 * 1024,
    }) })
  : null;
const devAttachments = config.devDbAttachmentsEnabled ? createDevAttachmentService({ authService: auth }) : null;
const publicAssets = config.publicAssetsEnabled ? createPublicAssetService({ authService: auth,
  catalog: await loadPublicAssetCatalog(config.publicAssetsManifest),
  objectStore: await createReadOnlyObjectStore({ directory: config.publicAssetsDirectory, maxObjectBytes: 2*1024*1024 }),
  legacyOrigin: config.publicAssetsLegacyOrigin }) : null;
const server = createApiServer({ auth, adminFinanceSettings, customers, customerDetails, customerWrites, pdv, production, catalog, catalogWrites, agenda, agendaWrites, files, stock, industrialBilling, suppliers, devAttachments, employees, publicAssets, config, pool });

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

try {
  await pool.query("select 1");
} catch (error) {
  console.error("api_startup_database_unavailable", { code: error?.code, message: error?.message });
  await pool.end().catch(() => undefined);
  process.exit(1);
}

// DEV HTTPS uses only a filesystem-protected Unix socket: no TCP listener.
if (config.privateFilesHttpsProxyEnabled) {
  const directory = "/run/anjolav-dev-api", socket = `${directory}/api.sock`;
  // Reject named/default POSIX ACLs, including on trusted parent directories.
  // Missing getfacl or an unexpected format is a startup failure.
  const execFileAsync = promisify(execFile);
  for (const ancestor of ["/", "/run", directory]) {
    const entry = await lstat(ancestor);
    if (!entry.isDirectory() || entry.isSymbolicLink() ||
        (ancestor !== directory && (entry.uid !== 0 || (entry.mode & 0o022) !== 0))) {
      throw new Error("Caminho do socket DEV inseguro.");
    }
    const { stdout } = await execFileAsync("/usr/bin/getfacl", ["-cp", ancestor], {
      timeout: 3000, maxBuffer: 4096, env: { PATH: "/usr/bin:/bin", LC_ALL: "C" },
    });
    const acl = stdout.trim().split("\n").filter((line) => !/^# flags: [sStT-]{3}$/.test(line));
    if (acl.length !== 3 || !/^user::[rwx-]{3}$/.test(acl[0]) ||
        !/^group::[rwx-]{3}$/.test(acl[1]) || !/^other::[rwx-]{3}$/.test(acl[2])) {
      throw new Error("ACL de diretório do socket DEV insegura.");
    }
  }
  const stat = await lstat(directory);
  const groups = process.getgroups?.() ?? [];
  if (!stat.isDirectory() || stat.isSymbolicLink() || await realpath(directory) !== directory ||
      stat.uid !== process.getuid?.() || !groups.includes(stat.gid) ||
      (stat.mode & 0o7777) !== 0o2770) {
    throw new Error("Diretório do socket DEV inseguro ou indisponível.");
  }
  // Never unlink a pre-existing socket; its owner and any active listener must
  // be investigated manually after an unclean shutdown.
  try { await lstat(socket); throw new Error("Socket DEV já existe."); }
  catch (error) { if (error?.code !== "ENOENT") throw error; }
  const oldMask = process.umask(0o117); // socket mode 0660; parent setgid chooses proxy group
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(socket, () => { server.removeListener("error", reject); resolve(); });
    });
  } finally { process.umask(oldMask); }
  const sock = await lstat(socket);
  if (!sock.isSocket() || sock.uid !== process.getuid() || sock.gid !== stat.gid || (sock.mode & 0o777) !== 0o660) {
    server.close();
    throw new Error("Permissões do socket DEV incompatíveis.");
  }
  console.info("api_started", { environment: config.appEnvironment, transport: "unix", poolMax: config.dbPoolMax });
} else {
  server.listen(config.port, config.privateFilesEnabled ? "127.0.0.1" : "0.0.0.0", () => {
    console.info("api_started", { environment: config.appEnvironment, port: config.port, poolMax: config.dbPoolMax });
  });
}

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
