import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { lstat, realpath, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { seedCatalogFixture } from "./fixtures/catalog-anexo-e2e-fixture.mjs";
import { createAuthService } from "../../../services/core-api/src/auth-service.mjs";
import { createCustomerService } from "../../../services/core-api/src/customer-service.mjs";
import { createCatalogService } from "../../../services/core-api/src/catalog-service.mjs";
import { createApiServer } from "../../../services/core-api/src/http.mjs";
import { loadConfig } from "../../../services/core-api/src/config.mjs";
import { createFileService, physicalKey } from "../../../services/core-api/src/file-service.mjs";
import { createReadOnlyObjectStore } from "../../../services/core-api/src/object-store.mjs";
import { loadPrivateFileCatalog } from "../../../services/core-api/src/private-file-catalog.mjs";

// Resolve the same pg dependency as core-api even when only its dependencies
// are installed; the harness remains outside the default test discovery.
const pg = createRequire(new URL("../../../services/core-api/package.json", import.meta.url))("pg");

const ROLE = /^[a-z_][a-z0-9_]{0,62}$/;
const TEMPLATE = /^anjolav_acl_clone_[a-z0-9_]{1,35}$/;
const CREATED = /^anjolav_e2e_[0-9a-f]{32}$/;
const GUARD = "CLUSTER_DESCARTAVEL_LOCAL_SEM_PRODUCAO";
const quoteName = (name) => `"${name}"`; // Only validated identifiers reach this function.
const silent = { info() {}, error() {} };

function requiredEnvironment() {
  const env = process.env;
  assert.equal(env.ANJOLAV_E2E_ISOLATED, GUARD, "Confirme apenas um cluster descartável e isolado.");
  const socket = env.ANJOLAV_E2E_SOCKET;
  const template = env.ANJOLAV_E2E_TEMPLATE;
  const admin = env.ANJOLAV_E2E_ADMIN_USER;
  const api = env.ANJOLAV_E2E_API_USER;
  const rawPort = env.ANJOLAV_E2E_PORT;
  const tempRoot = env.ANJOLAV_E2E_TMP_ROOT;
  const catalog = env.ANJOLAV_E2E_CATALOG ?? "false";
  assert.ok(typeof socket === "string" && path.isAbsolute(socket) && !socket.includes("\0"), "Socket Unix absoluto obrigatório.");
  assert.ok(typeof tempRoot === "string" && path.isAbsolute(tempRoot) && !tempRoot.includes("\0") && path.resolve(tempRoot) !== "/", "Diretório temporário privado obrigatório.");
  assert.ok(TEMPLATE.test(template || ""), "Nome do clone de origem inválido.");
  assert.ok(ROLE.test(admin || "") && ROLE.test(api || "") && admin !== api, "Papéis de administração e API inválidos.");
  assert.ok(/^[0-9]{1,5}$/.test(rawPort || "") && Number(rawPort) > 0 && Number(rawPort) <= 65535, "Porta inválida.");
  assert.ok(catalog === "true" || catalog === "false", "ANJOLAV_E2E_CATALOG deve ser true ou false.");
  return { socket: path.resolve(socket), tempRoot: path.resolve(tempRoot), port: Number(rawPort), template, admin, api,
    catalog: catalog === "true",
    adminPassword: env.ANJOLAV_E2E_ADMIN_PASSWORD ?? "", apiPassword: env.ANJOLAV_E2E_API_PASSWORD ?? "" };
}

function connection(env, user, password, database) {
  return { host: env.socket, port: env.port, user, password, database, ssl: false, connectionTimeoutMillis: 5000 };
}

// Exactly one end-to-end test: real HTTP server, actual auth service and a
// PostgreSQL database copied from the isolated template. No mocked DB or RLS.
test("API própria: sessão, clientes, catálogo opcional e um anexo com RLS", { timeout: 120_000 }, async () => {
  const env = requiredEnvironment();
  process.stdout.write(env.catalog ? "Catálogo: cenário habilitado.\n" : "Catálogo: desabilitado; somente indisponibilidade será verificada.\n");
  assert.equal(await realpath(env.socket), env.socket, "Socket não deve conter links simbólicos.");
  assert.equal((await lstat(env.socket)).isDirectory(), true, "Socket deve ser um diretório local.");
  assert.equal(await realpath(env.tempRoot), env.tempRoot, "Diretório temporário não deve conter links simbólicos.");
  const tempRootStat = await lstat(env.tempRoot);
  assert.ok(typeof process.getuid === "function" && tempRootStat.isDirectory() && tempRootStat.uid === process.getuid() &&
    (tempRootStat.mode & 0o077) === 0, "Diretório temporário deve ser privado e pertencer ao usuário do ensaio.");
  const maintenance = new pg.Client(connection(env, env.admin, env.adminPassword, "postgres"));
  const templateClient = new pg.Client(connection(env, env.admin, env.adminPassword, env.template));
  const database = `anjolav_e2e_${randomBytes(16).toString("hex")}`;
  assert.match(database, CREATED);
  let templateOpen = false, maintenanceOpen = false, created = false, createdOid = null;
  let owner = null, apiPool = null, server = null, tempDir = null, tempDirIdentity = null;
  const testErrors = [], cleanupErrors = [];
  try {
    await maintenance.connect(); maintenanceOpen = true;
    const endpoint = await maintenance.query(`select inet_server_addr() is null as unix_socket,
      current_database() as db, current_setting('server_version_num')::int as version,
      (select rolsuper from pg_roles where rolname = current_user) as superuser`);
    assert.equal(endpoint.rows[0]?.unix_socket, true);
    assert.equal(endpoint.rows[0]?.db, "postgres");
    assert.ok(endpoint.rows[0]?.version >= 170000 && endpoint.rows[0]?.version < 180000, "Use PostgreSQL 17 isolado.");
    assert.equal(endpoint.rows[0]?.superuser, true, "Admin do clone precisa criar cópia e preparar fixture.");
    const apiRole = await maintenance.query(`select r.rolcanlogin, r.rolsuper, r.rolbypassrls, r.rolcreaterole, r.rolcreatedb,
      r.rolreplication, pg_has_role(r.oid, 'anjolav_api'::regrole, 'MEMBER') as api_member,
      exists(select 1 from pg_roles p where (p.rolsuper or p.rolbypassrls or p.rolcreaterole or p.rolcreatedb or p.rolreplication)
        and pg_has_role(r.oid, p.oid, 'MEMBER')) as privileged_membership
      from pg_roles r where r.rolname = $1`, [env.api]);
    assert.equal(apiRole.rows.length, 1);
    assert.deepEqual(apiRole.rows[0], { rolcanlogin: true, rolsuper: false, rolbypassrls: false,
      rolcreaterole: false, rolcreatedb: false, rolreplication: false, api_member: true, privileged_membership: false });
    await templateClient.connect(); templateOpen = true;
    // Fingerprints in the ACL lab were collected with this search_path; the
    // pretty-printed definitions otherwise depend on the caller's search_path.
    await templateClient.query("set search_path = pg_catalog");
    const templateState = await templateClient.query(`select current_database() as db, inet_server_addr() is null as unix_socket,
      coalesce((select c.relrowsecurity from pg_class c where c.oid=to_regclass('public.produtos')),false) as products_rls,
      coalesce((select c.relrowsecurity from pg_class c where c.oid=to_regclass('public.clientes')),false) as clients_rls,
      coalesce((select c.relrowsecurity from pg_class c where c.oid=to_regclass('private.pdv_cliente_termos')),false) as terms_rls,
      coalesce((select not p.prosecdef from pg_proc p where p.oid=to_regprocedure('public.buscar_clientes_pdv(uuid,text,text)')),false) as search_invoker,
      to_regrole('anjolav_context_owner') is not null as context_owner`);
    const state = templateState.rows[0];
    assert.equal(state.db, env.template);
    assert.equal(state.unix_socket, true);
    assert.equal(state.clients_rls, true);
    assert.equal(state.terms_rls, true);
    assert.equal(state.search_invoker, true);
    assert.equal(state.context_owner, true);
    if (env.catalog) assert.equal(state.products_rls, true);
    const fileGuard = await templateClient.query(`select p.prosrc, p.prosecdef,
      p.proconfig @> array['search_path=pg_catalog, pg_temp','row_security=on']::text[] as settings,
      r.rolname as owner, not (r.rolcanlogin or r.rolsuper or r.rolbypassrls or r.rolcreatedb or r.rolcreaterole or r.rolreplication) as owner_safe,
      not exists(select 1 from pg_auth_members m where m.member=r.oid or m.roleid=r.oid) as owner_unshared,
      coalesce((select c.relrowsecurity from pg_class c where c.oid=to_regclass('storage.objects')),false) as storage_rls,
      has_function_privilege('anjolav_api',p.oid,'EXECUTE') as api_execute,
      has_any_column_privilege('anjolav_api','storage.objects','UPDATE') as api_update
      from pg_proc p join pg_roles r on r.oid=p.proowner
      where p.oid=to_regprocedure('private.anjolav_lock_authorized_file(text,text,uuid)')`);
    assert.equal(fileGuard.rows.length, 1, "Etapa 04 não encontrada.");
    const guard = fileGuard.rows[0];
    assert.equal(guard.owner, "anjolav_file_lock_owner");
    assert.equal(guard.prosecdef, true);
    assert.equal(guard.settings, true);
    assert.equal(guard.owner_safe, true);
    assert.equal(guard.owner_unshared, true);
    assert.equal(guard.storage_rls, true);
    assert.equal(guard.api_execute, true);
    assert.equal(guard.api_update, false);
    assert.equal(createHash("sha256").update(guard.prosrc).digest("hex"), "1393ed739ed35a455ee8370d2c2a7b5efe5ee9f2a0551da5bfcea45e14bdc14e", "Função de bloqueio diverge da etapa 04 revisada.");
    const trustedFunctions = await templateClient.query(`select count(*)::int as n from (values
      ('private','current_tenant_id','','b89b7ae3e805d8a0df19c4c75f60c2de'),
      ('private','can_access_area','_area text','51c2b66924596bef78f881cd6e087172'),
      ('private','has_any_module_access','_modules text[]','1e7e54e6e31d05ea1bb45e9c07049cfd'),
      ('public','get_my_security_context','','31fc39d704cc5500b588bf0938cd6449'),
      ('public','get_my_tenant_context','','cf2e223366c016935f808a534e179799')
    ) e(schema_name,name,args,digest)
    join pg_namespace n on n.nspname=e.schema_name
    join pg_proc p on p.pronamespace=n.oid and p.proname=e.name
      and pg_get_function_identity_arguments(p.oid)=e.args and p.prosecdef
    join pg_roles r on r.oid=p.proowner
    where md5(pg_get_functiondef(p.oid))=e.digest and r.rolname='anjolav_context_owner'
      and not r.rolsuper and not r.rolbypassrls and not r.rolcanlogin`);
    assert.equal(trustedFunctions.rows[0].n, 5, "Funções de contexto diferem do laboratório revisado.");
    const ownership = await templateClient.query(`select coalesce(bool_or(pg_has_role($1::regrole,c.relowner,'MEMBER')),false) as api_owns_scope
      from pg_class c where c.oid in (to_regclass('public.produtos'),to_regclass('public.clientes'),to_regclass('private.pdv_cliente_termos'))`, [env.api]);
    assert.equal(ownership.rows[0].api_owns_scope, false, "Login da API não pode controlar o owner das tabelas.");
    await templateClient.end(); templateOpen = false;
    const active = await maintenance.query("select count(*)::int as n from pg_stat_activity where datname=$1", [env.template]);
    assert.equal(active.rows[0].n, 0, "Feche conexões ao template isolado; nenhuma sessão será encerrada pelo teste.");
    await maintenance.query(`create database ${quoteName(database)} template ${quoteName(env.template)}`);
    created = true;
    const dbInfo = await maintenance.query("select oid::text as oid from pg_database where datname=$1", [database]);
    assert.equal(dbInfo.rows.length, 1); createdOid = dbInfo.rows[0].oid;

    owner = new pg.Client(connection(env, env.admin, env.adminPassword, database));
    await owner.connect();
    const fixture = await seedCatalogFixture(owner, { includeCatalog: env.catalog });
    apiPool = new pg.Pool({ ...connection(env, env.api, env.apiPassword, database), max: 4 });
    // Check the actual login and role; never use the owner connection for API calls.
    const probe = await apiPool.connect();
    try {
      await probe.query("begin");
      const identity = await probe.query("select current_user as login, inet_server_addr() is null as unix_socket");
      assert.equal(identity.rows[0].login, env.api);
      assert.equal(identity.rows[0].unix_socket, true);
      await probe.query("set local role anjolav_api");
      const rls = await probe.query(`select current_user as role, coalesce(row_security_active(to_regclass('public.produtos')),false) as products,
        row_security_active('public.clientes'::regclass) as clients, row_security_active('private.pdv_cliente_termos'::regclass) as terms`);
      assert.equal(rls.rows[0].role, "anjolav_api");
      assert.equal(rls.rows[0].clients, true);
      assert.equal(rls.rows[0].terms, true);
      if (env.catalog) assert.equal(rls.rows[0].products, true);
      const claims = JSON.stringify({ sub: fixture.actor, role: "authenticated", aal: "aal1" });
      for (const [key, value] of [["request.jwt.claim.sub", fixture.actor], ["request.jwt.claim.role", "authenticated"],
        ["request.jwt.claim", claims], ["request.jwt.claims", claims]]) {
        await probe.query("select set_config($1,$2,true)", [key, value]);
      }
      const foreignClients = await probe.query("select id from public.clientes where id=$1", [fixture.otherCustomer]);
      assert.equal(foreignClients.rows.length, 0, "A RLS de clientes deve filtrar outra empresa.");
      if (env.catalog) {
        const foreignProducts = await probe.query("select id from public.produtos where id=$1", [fixture.otherProduct]);
        assert.equal(foreignProducts.rows.length, 0, "A RLS de produtos deve filtrar outra empresa.");
      }
      // The second identity has the relevant module and area in its own
      // company: its HTTP denial below must not be caused by a missing module.
      const otherClaims = JSON.stringify({ sub: fixture.otherActor, role: "authenticated", aal: "aal1" });
      for (const [key, value] of [["request.jwt.claim.sub", fixture.otherActor], ["request.jwt.claim.role", "authenticated"],
        ["request.jwt.claim", otherClaims], ["request.jwt.claims", otherClaims]]) {
        await probe.query("select set_config($1,$2,true)", [key, value]);
      }
      const otherScope = await probe.query(`select private.current_tenant_id()=$1::uuid as tenant,
        private.has_any_module_access(array['ordens']::text[]) as module,
        private.can_access_area('residencial') as area`, [fixture.otherTenant]);
      assert.deepEqual(otherScope.rows[0], { tenant: true, module: true, area: true });
      await probe.query("rollback");
    } finally { await probe.query("rollback").catch(() => {}); probe.release(); }

    // Only one fictional object and manifest are created under an operator's
    // private scratch directory; the live store is never opened.
    tempDir = await mkdtemp(path.join(env.tempRoot, "anjolav-e2e-files-"));
    tempDirIdentity = await lstat(tempDir);
    const storeDir = path.join(tempDir, "objects");
    const manifestPath = path.join(tempDir, "manifest.json");
    await mkdir(storeDir, { mode: 0o700 });
    const { bytes, ...fileEntry } = fixture.attachment;
    const objectPath = path.join(storeDir, physicalKey(fileEntry));
    await writeFile(objectPath, bytes, { mode: 0o600, flag: "wx" });
    await writeFile(manifestPath, JSON.stringify({ version: 2, objects: [{ ...fileEntry, source: "fixture-anexo" }] }),
      { mode: 0o600, flag: "wx" });
    const fileCatalog = await loadPrivateFileCatalog({ manifestPath });
    const objectStore = await createReadOnlyObjectStore({ directory: storeDir, maxObjectBytes: 8 * 1024 * 1024 });

    // loadConfig is exercised, while the actual pool is constructed explicitly
    // with the Unix socket above; the placeholder URL is never connected to.
    const config = loadConfig({ ANJOLAV_APP_ENV: "test", ANJOLAV_CATALOG_READ_ENABLED: String(env.catalog),
      ANJOLAV_PRIVATE_FILES_ENABLED: "true", ANJOLAV_PRIVATE_FILES_DIR: storeDir, ANJOLAV_PRIVATE_FILES_MANIFEST: manifestPath,
      DATABASE_URL: "postgresql://placeholder/isolated_e2e", APP_ORIGIN: "http://127.0.0.1:5173", COOKIE_SECURE: "false",
      JWT_ACCESS_SECRET: "j".repeat(48), REFRESH_TOKEN_PEPPER: "r".repeat(48), AUTH_TOKEN_PEPPER: "a".repeat(48),
      MFA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"), AUTH_TOKEN_DELIVERY: "disabled" });
    assert.equal(config.catalogReadEnabled, env.catalog);
    assert.equal(config.privateFilesDirectory, storeDir);
    assert.equal(config.privateFilesEnabled, true);
    const auth = createAuthService({ pool: apiPool, config, logger: silent });
    server = createApiServer({ auth, customers: createCustomerService({ authService: auth }),
      catalog: env.catalog ? createCatalogService({ authService: auth }) : null,
      files: createFileService({ authService: auth, objectStore, catalog: fileCatalog }), config, pool: apiPool, logger: silent });
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    const base = `http://127.0.0.1:${server.address().port}`;
    async function post(route, payload, token, cookie) {
      const headers = { "Content-Type": "application/json", Origin: config.appOrigin };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (cookie) headers.Cookie = cookie;
      const response = await fetch(base + route, { method: "POST", headers, body: JSON.stringify(payload) });
      return { status: response.status, body: await response.json(), cookie: response.headers.get("set-cookie"), origin: response.headers.get("access-control-allow-origin") };
    }
    async function readFile(token) {
      const headers = { "Content-Type": "application/json", Origin: config.appOrigin };
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(`${base}/v1/files/read`, { method: "POST", headers,
        body: JSON.stringify({ bucket: fileEntry.bucket, path: fileEntry.path }) });
      return { status: response.status, headers: response.headers, bytes: Buffer.from(await response.arrayBuffer()) };
    }
    const wrong = await post("/v1/auth/login", { login: fixture.login, password: "Senha-errada-2026!" });
    assert.equal(wrong.status, 401);
    const login = await post("/v1/auth/login", { login: fixture.login, password: fixture.password });
    assert.equal(login.status, 200);
    assert.equal(login.body.data?.state, "authenticated", "Fixture deve ser membro sem MFA obrigatório.");
    assert.equal(login.origin, config.appOrigin);
    assert.ok(login.cookie?.startsWith("anjolav_refresh="));
    const refreshed = await post("/v1/auth/refresh", {}, undefined, login.cookie.split(";", 1)[0]);
    assert.equal(refreshed.status, 200);
    const token = refreshed.body.data.accessToken;
    assert.ok(typeof token === "string" && token.length > 20);
    const query = { tenantId: fixture.tenant, area: "residencial", term: fixture.marker };
    assert.equal((await post("/v1/customers/search", query)).status, 401);
    const customers = await post("/v1/customers/search", query, token);
    assert.equal(customers.status, 200);
    assert.deepEqual(customers.body.data.items.map((item) => item.id), [fixture.customer]);
    assert.equal((await post("/v1/customers/search", { ...query, tenantId: fixture.otherTenant }, token)).status, 403);
    assert.equal((await post("/v1/customers/search", { ...query, area: "industrial" }, token)).status, 403);
    if (env.catalog) {
      const products = await post("/v1/catalog/products/search", query, token);
      assert.equal(products.status, 200);
      assert.deepEqual(new Set(products.body.data.items.map((item) => item.id)), new Set([fixture.product, fixture.inactiveProduct]));
      assert.equal(products.body.data.total, 2);
      const firstPage = await post("/v1/catalog/products/search", { ...query, page: 1, pageSize: 1 }, token);
      const secondPage = await post("/v1/catalog/products/search", { ...query, page: 2, pageSize: 1 }, token);
      assert.equal(firstPage.status, 200);
      assert.equal(firstPage.body.data.hasMore, true);
      assert.equal(secondPage.status, 200);
      assert.equal(secondPage.body.data.hasMore, false);
      assert.notEqual(firstPage.body.data.items[0].id, secondPage.body.data.items[0].id);
      const services = await post("/v1/catalog/services/search", query, token);
      assert.equal(services.status, 200);
      assert.deepEqual(services.body.data.items.map((item) => item.id), [fixture.product]);
      const visible = await post("/v1/catalog/products/get", { tenantId: fixture.tenant, area: "residencial", productId: fixture.product }, token);
      assert.equal(visible.status, 200);
      assert.equal(visible.body.data.id, fixture.product);
      assert.equal((await post("/v1/catalog/products/get", { tenantId: fixture.tenant, area: "residencial", productId: fixture.otherProduct }, token)).status, 404);
      assert.equal((await post("/v1/catalog/products/search", { ...query, tenantId: fixture.otherTenant }, token)).status, 403);
      assert.equal((await post("/v1/catalog/products/search", { ...query, area: "industrial" }, token)).status, 403);
    } else {
      assert.equal((await post("/v1/catalog/products/search", query, token)).status, 503);
    }
    const limited = await post("/v1/auth/login", { login: fixture.limitedLogin, password: fixture.password });
    assert.equal(limited.status, 200);
    assert.equal(limited.body.data?.state, "authenticated");
    assert.equal((await post("/v1/customers/search", query, limited.body.data.accessToken)).status, 200);
    if (env.catalog) assert.equal((await post("/v1/catalog/products/search", query, limited.body.data.accessToken)).status, 403);
    const other = await post("/v1/auth/login", { login: fixture.otherLogin, password: fixture.password });
    assert.equal(other.status, 200);
    assert.equal(other.body.data?.state, "authenticated");
    assert.equal(other.body.data.context?.securityContext?.tenantId, fixture.otherTenant);

    const anonymousFile = await readFile();
    assert.equal(anonymousFile.status, 401);
    assert.equal(anonymousFile.bytes.includes(bytes), false);
    const permittedFile = await readFile(token);
    assert.equal(permittedFile.status, 200);
    assert.equal(permittedFile.headers.get("content-type"), "application/octet-stream");
    assert.match(permittedFile.headers.get("cache-control"), /no-store/);
    assert.equal(permittedFile.bytes.length, fileEntry.sizeBytes);
    assert.deepEqual(permittedFile.bytes, bytes);
    assert.equal(createHash("sha256").update(permittedFile.bytes).digest("hex"), fileEntry.sha256);
    const withoutModule = await readFile(limited.body.data.accessToken);
    assert.equal(withoutModule.status, 403);
    assert.equal(withoutModule.bytes.includes(bytes), false);
    const otherTenantFile = await readFile(other.body.data.accessToken);
    assert.equal(otherTenantFile.status, 403);
    assert.equal(otherTenantFile.bytes.includes(bytes), false);
    // Tamper with the same private test object without changing its size. A
    // wrong hash must cause an HTTP error, never return the modified bytes.
    const corrupted = Buffer.from(bytes);
    corrupted[0] ^= 1;
    await writeFile(objectPath, corrupted, { flag: "r+" });
    const integrityFailure = await readFile(token);
    assert.equal(integrityFailure.status, 503);
    assert.equal(integrityFailure.bytes.includes(corrupted), false);
    assert.equal(integrityFailure.bytes.includes(bytes), false);
    assert.equal((await post("/v1/auth/logout", {}, token)).status, 200);
    assert.equal((await post("/v1/customers/search", query, token)).status, 401);
  } catch (error) {
    testErrors.push(error);
  }
  try {
    if (server?.listening) await new Promise((resolve) => server.close((error) => { if (error) cleanupErrors.push(error); resolve(); }));
    if (apiPool) await apiPool.end().catch((error) => cleanupErrors.push(error));
    if (owner) await owner.end().catch((error) => cleanupErrors.push(error));
    if (templateOpen) await templateClient.end().catch((error) => cleanupErrors.push(error));
    if (created && maintenanceOpen) {
      try {
        const existing = await maintenance.query("select oid::text as oid from pg_database where datname=$1", [database]);
        if (!createdOid || existing.rows.length !== 1 || existing.rows[0].oid !== createdOid) {
          throw new Error("Identidade da cópia temporária não confirmada; remoção recusada.");
        }
        await maintenance.query(`drop database ${quoteName(database)}`);
      } catch (error) {
        process.stderr.write(`A cópia descartável ${database} exige inspeção manual.\n`);
        cleanupErrors.push(error);
      }
    }
    if (maintenanceOpen) await maintenance.end().catch((error) => cleanupErrors.push(error));
    if (tempDir) {
      try {
        const current = await lstat(tempDir);
        if (!tempDirIdentity || !current.isDirectory() || current.uid !== process.getuid() ||
            current.dev !== tempDirIdentity.dev || current.ino !== tempDirIdentity.ino ||
            await realpath(tempDir) !== tempDir || path.dirname(tempDir) !== env.tempRoot) {
          throw new Error("Identidade do diretório temporário não confirmada; remoção recusada.");
        }
        await rm(tempDir, { recursive: true });
      } catch (error) {
        process.stderr.write(`Diretório temporário exige inspeção manual: ${tempDir}\n`);
        cleanupErrors.push(error);
      }
    }
  } catch (error) {
    cleanupErrors.push(error);
  }
  if (cleanupErrors.length) throw new AggregateError([...testErrors, ...cleanupErrors], "Limpeza incompleta do ensaio isolado.");
  if (testErrors.length) throw testErrors[0];
});
