import assert from "node:assert/strict";
import test from "node:test";
import { createStorageAuthorization } from "../src/storage-authorization.mjs";

const tenantA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const tenantB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const orderA = "11111111-1111-4111-8111-111111111111";
const orderB = "22222222-2222-4222-8222-222222222222";
const stop = "33333333-3333-4333-8333-333333333333";
const file = "44444444-4444-4444-8444-444444444444";
const userA = "55555555-5555-4555-8555-555555555555";
const userB = "66666666-6666-4666-8666-666666666666";
const order = (tenant, id) => `${tenant}/${id}/avaria/${file}.jpg`;
const delivery = (tenant, route) => `${tenant}/${route}/${stop}/photo/${file}.jpg`;
const denied = { code: "storage_access_denied", status: 403 };

// Models the database response, not PostgreSQL/RLS itself. These tests verify
// that the guard uses the authenticated account, bound path, and fail-closed
// response handling; a disposable copy of the real schema is still needed.
function fixture() {
  const calls = [];
  const sessions = {
    a: { id: userA, tenant: tenantA, module: true, area: true, driver: true },
    b: { id: userB, tenant: tenantB, module: true, area: true, driver: true },
    noModule: { id: userA, tenant: tenantA, module: false, area: true, driver: true },
    noArea: { id: userA, tenant: tenantA, module: true, area: false, driver: true },
    noDriver: { id: userA, tenant: tenantA, module: true, area: true, driver: false },
  };
  const objects = new Set([
    `order-attachments:${order(tenantA, orderA)}`,
    `order-attachments:${order(tenantB, orderB)}`,
    `delivery-evidence:${delivery(tenantA, orderA)}`,
    `delivery-evidence:${delivery(tenantB, orderB)}`,
  ]);
  const authService = { async authenticate(token, callback) {
    const account = sessions[token];
    if (!account) throw Object.assign(new Error("invalid session"), { code: "invalid_session" });
    return callback({ account, client: { async query(sql, params) {
      calls.push({ sql, params });
      const [path, uid] = params;
      const isOrder = sql.includes("private.order_attachment_access($1)");
      const bucket = isOrder ? "order-attachments" : "delivery-evidence";
      const expectedId = account.tenant === tenantA ? orderA : orderB;
      const allowed = uid === account.id && path.split("/")[0] === account.tenant
        && path.split("/")[1] === expectedId && account.area
        && (isOrder ? account.module : account.driver)
        && objects.has(`${bucket}:${path}`);
      return { rows: [{ allowed }] };
    } } });
  } };
  return { service: createStorageAuthorization({ authService }), calls };
}

async function decide(service, token, bucket, path, operation = "read") {
  return service.authorize({ accessToken: token, operation, bucket, path });
}

test("leitura usa identidade autenticada e a função real correspondente ao bucket", async () => {
  const { service, calls } = fixture();
  for (const [bucket, path, predicate] of [
    ["order-attachments", order(tenantA, orderA), "private.order_attachment_access($1)"],
    ["delivery-evidence", delivery(tenantA, orderA), "private.can_access_delivery_evidence($1)"],
  ]) {
    assert.deepEqual(await decide(service, "a", bucket, path), { bucket, path });
    const call = calls.at(-1);
    assert.ok(call.sql.includes(predicate));
    assert.ok(call.sql.includes("auth.uid() = $2::uuid"));
    assert.ok(call.sql.includes("private.current_tenant_id()"));
    assert.ok(call.sql.includes("from storage.objects"));
    assert.deepEqual(call.params, [path, userA]);
  }
});

test("nega acesso cruzado, caminho com empresa adulterada e objeto inexistente", async () => {
  const { service } = fixture();
  for (const [token, bucket, path] of [
    ["a", "order-attachments", order(tenantB, orderB)],
    ["b", "order-attachments", order(tenantA, orderA)],
    ["a", "order-attachments", order(tenantA, orderB)],
    ["a", "delivery-evidence", delivery(tenantB, orderB)],
    ["b", "delivery-evidence", delivery(tenantA, orderA)],
    ["a", "delivery-evidence", delivery(tenantA, orderB)],
    ["a", "order-attachments", order(tenantA, orderA).replace(file, stop)],
  ]) await assert.rejects(decide(service, token, bucket, path), denied);
});

test("nega falta de módulo, área ou motorista e sessão inválida", async () => {
  const { service } = fixture();
  await assert.rejects(decide(service, "noModule", "order-attachments", order(tenantA, orderA)), denied);
  await assert.rejects(decide(service, "noArea", "order-attachments", order(tenantA, orderA)), denied);
  await assert.rejects(decide(service, "noArea", "delivery-evidence", delivery(tenantA, orderA)), denied);
  await assert.rejects(decide(service, "noDriver", "delivery-evidence", delivery(tenantA, orderA)), denied);
  await assert.rejects(decide(service, "missing", "order-attachments", order(tenantA, orderA)), { code: "invalid_session" });
});

test("nega mutações, buckets desconhecidos e caminhos inválidos antes de consultar o banco", async () => {
  const { service, calls } = fixture();
  const path = order(tenantA, orderA);
  for (const operation of ["write", "upload", "create", "update", "delete", "remove", "READ", ""]) {
    await assert.rejects(decide(service, "a", "order-attachments", path, operation), denied);
  }
  for (const [bucket, invalid] of [
    ["other", path], ["__proto__", path], ["order-attachments", `${path}/extra`],
    ["order-attachments", path.replace("avaria", "../avaria")],
    ["order-attachments", path.replace(".jpg", ".exe")],
    ["delivery-evidence", delivery(tenantA, orderA).replace("photo", "outro")],
    ["delivery-evidence", delivery(tenantA, orderA).replace(".jpg", ".pdf")],
  ]) await assert.rejects(decide(service, "a", bucket, invalid), denied);
  assert.equal(calls.length, 0);
});

test("nega resultados ausentes ou não booleanos e propaga falhas do banco", async () => {
  for (const response of [{ rows: [] }, { rows: [{ allowed: null }] }, { rows: [{ allowed: "true" }] }, { rows: [{ allowed: true }, { allowed: true }] }]) {
    const service = createStorageAuthorization({ authService: { authenticate: async (_, cb) => cb({ account: { id: userA }, client: { query: async () => response } }) } });
    await assert.rejects(decide(service, "a", "order-attachments", order(tenantA, orderA)), denied);
  }
  const error = new Error("permission denied");
  const service = createStorageAuthorization({ authService: { authenticate: async (_, cb) => cb({ account: { id: userA }, client: { query: async () => { throw error; } } }) } });
  await assert.rejects(decide(service, "a", "order-attachments", order(tenantA, orderA)), (actual) => actual === error);
  assert.throws(() => createStorageAuthorization(), TypeError);
});
