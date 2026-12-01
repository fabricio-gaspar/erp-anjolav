import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomBytes, randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import process from "node:process";
import test from "node:test";
import { URL } from "node:url";
import { createAuthService } from "../../../services/core-api/src/auth-service.mjs";
import { loadConfig } from "../../../services/core-api/src/config.mjs";
import { createCustomerService } from "../../../services/core-api/src/customer-service.mjs";
import { createCustomerWriteService } from "../../../services/core-api/src/customer-write-service.mjs";
import { createApiServer } from "../../../services/core-api/src/http.mjs";
import { seedCatalogFixture } from "./fixtures/directory-e2e-fixture.mjs";

const { Client, Pool } = createRequire(new URL("../../../services/core-api/package.json", import.meta.url))("pg");
const silent = { info() {}, error() {} };

test("Clientes DEV: gravação HTTP, gatilhos reais, concorrência e isolamento", { timeout: 60_000 }, async t => {
  assert.equal(process.env.ANJOLAV_E2E_ISOLATED, "CLUSTER_DESCARTAVEL_LOCAL_SEM_PRODUCAO");
  const template = process.env.ANJOLAV_E2E_TEMPLATE;
  assert.match(template ?? "", /^anjolav_acl_clone_[a-z0-9_]{1,35}$/);
  // Use the local Unix socket when PostgreSQL has no TCP listener.
  const host = process.env.ANJOLAV_E2E_SOCKET || "127.0.0.1";
  if (host !== "127.0.0.1") {
    assert.ok(host.startsWith("/"));
    assert.equal(await realpath(host), host);
  }
  const port = Number(process.env.ANJOLAV_E2E_PORT ?? 5432);
  assert.ok(Number.isInteger(port) && port > 0 && port < 65_536);
  const connection = { host, port, connectionTimeoutMillis: 3000, ssl: false };
  const database = "anjolav_acl_clone_e2e_" + randomBytes(12).toString("hex");
  const maintenance = new Client({ ...connection, user: "postgres", database: "postgres" });
  await maintenance.connect();
  t.after(() => maintenance.end());
  const probe = new Client({ ...connection, user: "postgres", database: template });
  await probe.connect();
  try {
    const { rows: [row] } = await probe.query(`select private.customer_write_ready_dev() as ready,
      current_setting('server_version_num')::int / 10000 as version,
      not exists(select from public.clientes) and not exists(select from public.enderecos_clientes) as empty`);
    assert.deepEqual(row, { ready: true, version: 17, empty: true });
  } finally {
    await probe.end();
  }
  await maintenance.query(`create database ${database} template ${template}`);
  const owner = new Client({ ...connection, user: "postgres", database });
  const pool = new Pool({ ...connection, user: "anjolav_lab_api", database, max: 4 });
  let server;
  try {
    await owner.connect();
    const fixture = await seedCatalogFixture(owner, { includeCatalog: false });
    const config = loadConfig({
      ANJOLAV_APP_ENV: "development", ANJOLAV_CUSTOMER_WRITE_ENABLED: "true",
      DATABASE_URL: "postgresql://placeholder/isolated_e2e", APP_ORIGIN: "http://127.0.0.1:5173",
      JWT_ACCESS_SECRET: "j".repeat(48), REFRESH_TOKEN_PEPPER: "r".repeat(48), AUTH_TOKEN_PEPPER: "a".repeat(48),
      MFA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    });
    const auth = createAuthService({ pool, config, logger: silent });
    server = createApiServer({ auth, customers: createCustomerService({ authService: auth }),
      customerWrites: createCustomerWriteService({ authService: auth }), config, pool, logger: silent });
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    async function post(path, payload, token, expectedStatus = 200) {
      const headers = { "Content-Type": "application/json", Origin: config.appOrigin };
      if (token) headers.Authorization = "Bearer " + token;
      const response = await globalThis.fetch(base + "/v1/" + path, { method: "POST", headers, body: JSON.stringify(payload) });
      const body = await response.json();
      const expected = Array.isArray(expectedStatus) ? expectedStatus : [expectedStatus];
      assert.ok(expected.includes(response.status), `${path} returned ${response.status}: ${JSON.stringify(body.error)}`);
      return body.data ?? body.error;
    }
    const login = async name => {
      const result = await post("auth/login", { login: name, password: fixture.password });
      assert.equal(result.state, "authenticated");
      return result.accessToken;
    };
    const token = await login(fixture.login);
    const secondToken = await login(fixture.limitedLogin);
    const residential = { tenantId: fixture.tenant, area: "residencial" };
    const industrial = { ...residential, area: "industrial" };
    const identity = {
      personType: "cpf", classification: "domestico", document: "52998224725",
      legalName: "Nome Fictício DEV", tradeName: "", email: "ficticio@example.test",
      phone: "+55 (11) 91234-5678", secondaryPhone: "", contact: "", stateRegistration: "",
      municipalRegistration: "", taxRegime: "", notes: "",
    };

    await post("customers/save", { ...residential, identity }, null, 401);
    await post("customers/save", { ...residential, identity }, secondToken, 403);
    await post("customers/save", { ...residential, tenantId: fixture.otherTenant, identity }, token, 403);
    await post("customers/save", { ...industrial, identity: { ...identity, classification: "industrial" } }, token, 403);
    await post("customers/save", { ...residential, identity: { ...identity, document: "00000000000" } }, token, 400);
    await post("customers/edit/get", { ...residential, customerId: fixture.otherCustomer }, token, 404);
    await post("customers/save", { ...residential, identity: { ...identity, clientId: fixture.industrialCustomer } }, token, 404);

    const { customer } = await post("customers/save", { ...residential, identity }, token);
    assert.equal(customer.classificacao, "domestico");
    assert.equal(customer.cpf_cnpj, "529.982.247-25");
    assert.equal(customer.tabela_preco_tipo, "padrao");
    const savedRef = { ...residential, customerId: customer.id };
    assert.equal((await post("customers/edit/get", savedRef, token)).customer.razao_social, identity.legalName);
    assert.equal((await post("customers/edit/review", { ...residential, identity }, token)).items[0].maskedDocument, "***4725");
    const firstSearch = await post("customers/search", { ...residential, term: "nome ficticio" }, token);
    assert.ok(firstSearch.items.some(item => item.id === customer.id), "O gatilho mantém o índice de pesquisa do PDV");
    const edit = { ...identity, clientId: customer.id, legalName: "Registro Revisado DEV" };
    assert.equal((await post("customers/save", { ...residential, identity: edit }, token)).customer.razao_social, edit.legalName);
    assert.deepEqual((await post("customers/search", { ...residential, term: "nome ficticio" }, token)).items, []);
    assert.ok((await post("customers/search", { ...residential, term: "registro revisado" }, token)).items.some(item => item.id === customer.id));

    // Enable a second writer for independent PostgreSQL transactions.
    await owner.query("begin");
    try {
      // This is fixture setup for permissions, outside the customer service.
      await owner.query("set local session_replication_role = 'replica'");
      await owner.query("insert into public.modulo_permissoes(tenant_id,funcionario_id,modulo_key,tem_acesso) values ($1,$2,'clientes',true)",
        [fixture.tenant, fixture.limitedEmployee]);
      await owner.query("insert into public.area_permissoes(tenant_id,user_id,area) values ($1,$2,'industrial')",
        [fixture.tenant, fixture.limitedActor]);
      await owner.query("commit");
    } catch (error) {
      await owner.query("rollback");
      throw error;
    }
    const otherArea = { ...edit, clientId: null, classification: "industrial" };
    const docConflict = await post("customers/save", {
      ...industrial, identity: { ...otherArea, legalName: "Outro nome", document: "52998224725" },
    }, secondToken, 409);
    const nameConflict = await post("customers/save", {
      ...industrial, identity: { ...otherArea, legalName: "Registro   Révisado DEV", document: "", phone: "11912345678" },
    }, secondToken, 409);
    assert.deepEqual(docConflict, nameConflict, "Conflitos não retornam dados do cadastro em outra área");
    const industrialCustomer = (await post("customers/save", {
      ...industrial, identity: { ...otherArea, personType: "cnpj", document: "11222333000181", phone: "", legalName: "Indústria DEV" },
    }, secondToken)).customer;
    assert.equal(industrialCustomer.classificacao, "industrial");
    assert.equal(industrialCustomer.cpf_cnpj, "11.222.333/0001-81");

    const race = { ...identity, document: "", legalName: "Cadastro Concorrente DEV", phone: "11988887777" };
    const outcomes = await Promise.all([token, secondToken].map(actor =>
      post("customers/save", { ...residential, identity: race }, actor, [200, 409])));
    assert.equal(outcomes.filter(result => result.customer).length, 1);
    assert.deepEqual(outcomes.find(result => result.code), nameConflict);

    const address = { id: null, clientId: customer.id, type: "entrega", name: "", postalCode: "12345-678",
      street: "Rua   Fictícia", number: "42", complement: "", neighborhood: "", city: "São Paulo", state: "SP",
      country: "Brasil", latitude: null, longitude: null, primary: false, instructions: "" };
    const saveAddress = (value, actor = token, status = 200, ref = savedRef) =>
      post("customers/address/save", { ...ref, address: value }, actor, status);
    const { address: first } = await saveAddress(address);
    assert.equal(first.cep, "12345678");
    assert.equal(first.logradouro, "Rua Fictícia");
    assert.equal(first.principal, true, "O primeiro endereço vira principal pelo gatilho");
    const { address: second } = await saveAddress({ ...address, street: "Rua B", primary: true });
    assert.equal(second.principal, true);
    const { address: updated } = await saveAddress({ ...address, id: first.id, street: "Rua editada", primary: true });
    assert.equal(updated.principal, true);
    assert.equal(updated.logradouro, "Rua editada");
    await saveAddress({ ...address, id: randomUUID(), primary: true }, token, 404);
    await saveAddress({ ...address, clientId: fixture.otherCustomer }, token, 404, { ...residential, customerId: fixture.otherCustomer });
    await saveAddress({ ...address, clientId: industrialCustomer.id }, token, 404, { ...residential, customerId: industrialCustomer.id });
    const list = () => post("customers/edit/addresses", savedRef, token);
    assert.deepEqual((await list()).items.map(item => [item.id, item.principal]), [[first.id, true], [second.id, false]]);
    await Promise.all([
      saveAddress({ ...address, id: first.id, primary: true }, token),
      saveAddress({ ...address, id: second.id, primary: true }, secondToken),
    ]);
    assert.equal((await list()).items.filter(item => item.principal).length, 1);
    const industrialAddress = await saveAddress({ ...address, clientId: industrialCustomer.id }, secondToken, 200,
      { ...industrial, customerId: industrialCustomer.id });
    assert.equal(industrialAddress.address.cliente_id, industrialCustomer.id);

    const restricted = await pool.connect();
    try {
      await restricted.query("begin");
      await restricted.query("set local role anjolav_api");
      await restricted.query("select set_config('request.jwt.claim.sub',$1,true)", [fixture.actor]);
      const { rows: [acl] } = await restricted.query(`select
        has_function_privilege(current_user,'private.can_access_client(uuid)','EXECUTE') as legacy,
        has_column_privilege(current_user,'public.clientes','tabela_preco_tipo','UPDATE') as pricing,
        has_column_privilege(current_user,'public.enderecos_clientes','cliente_id','UPDATE') as reparenting,
        has_table_privilege(current_user,'public.enderecos_clientes','DELETE') as deletion`);
      assert.deepEqual(acl, { legacy: false, pricing: false, reparenting: false, deletion: false });
      const otherRows = await restricted.query("select id from public.enderecos_clientes where cliente_id=$1", [industrialCustomer.id]);
      assert.deepEqual(otherRows.rows, []);
      const noCrossTenant = await restricted.query("update public.clientes set razao_social='Tentativa' where id=$1", [fixture.otherCustomer]);
      assert.equal(noCrossTenant.rowCount, 0);
      await assert.rejects(restricted.query(
        "insert into public.clientes(tenant_id,razao_social,classificacao) values ($1,'Tentativa','domestico')",
        [fixture.otherTenant]), { code: "42501" });
    } finally {
      await restricted.query("rollback");
      restricted.release();
    }

    // Authorization dependencies are part of the write contract too: a change
    // to their RLS must fail closed even when this actor still has access.
    await owner.query("alter table public.tenant_memberships disable row level security");
    try {
      const contextUnavailable = await post("customers/edit/addresses", savedRef, token, 503);
      assert.equal(contextUnavailable.code, "customer_write_security_unavailable");
    } finally {
      await owner.query("alter table public.tenant_memberships enable row level security");
    }
    assert.equal((await list()).items.length, 2);
    await owner.query("alter policy anjolav_ctx_memberships on public.tenant_memberships using (true)");
    try {
      const contextUnavailable = await post("customers/edit/addresses", savedRef, token, 503);
      assert.equal(contextUnavailable.code, "customer_write_security_unavailable");
    } finally {
      await owner.query("alter policy anjolav_ctx_memberships on public.tenant_memberships using (user_id=(select auth.uid()))");
    }
    assert.equal((await list()).items.length, 2);
    await owner.query("grant create on schema private to authenticated");
    try {
      const contextUnavailable = await post("customers/edit/addresses", savedRef, token, 503);
      assert.equal(contextUnavailable.code, "customer_write_security_unavailable");
    } finally {
      await owner.query("revoke create on schema private from authenticated");
    }
    assert.equal((await list()).items.length, 2);

    // Fingerprint drift blocks even a user who has the required module and area.
    await owner.query("alter table public.enderecos_clientes disable trigger normalize_client_address");
    const unavailable = await post("customers/edit/addresses", savedRef, token, 503);
    assert.equal(unavailable.code, "customer_write_security_unavailable");
    await owner.query("alter table public.enderecos_clientes enable trigger normalize_client_address");
    assert.equal((await list()).items.length, 2);
    // Last: REVOKE of a table privilege also changes existing column grants.
    // The enclosing disposable database is discarded instead of repairing ACLs.
    await owner.query("grant select on public.tenant_memberships to anjolav_context_owner");
    const aclUnavailable = await post("customers/edit/addresses", savedRef, token, 503);
    assert.equal(aclUnavailable.code, "customer_write_security_unavailable");
  } finally {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    await pool.end();
    await owner.end();
    await maintenance.query(`drop database ${database}`);
  }
});
