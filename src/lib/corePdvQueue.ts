import type { CustomerSearchArea } from "./coreCustomerClient";
import { CorePdvError } from "./corePdvClient";
import type { PdvSaleRequest } from "./pdvSale";

// Separate from the official ERP database and guarded by a single cross-tab lock.
const databaseName = "anjolav-core-pdv-offline-dev-v1";
const lockName = "anjolav-core-pdv-offline-dev-v1";
export const corePdvQueueChannel = "anjolav-core-pdv-queue-changed";
function notifyQueueChange() {
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(corePdvQueueChannel);
      channel.postMessage("changed");
      channel.close();
    }
  } catch { /* Notification is optional; it must not undo a persisted result. */ }
}
const encoder = new TextEncoder();
type Scope = { actorId: string; tenantId: string; area: CustomerSearchArea };
type State = "pending" | "review" | "confirmed";
type Payload = { version: 1; state: State; request: PdvSaleRequest; orderId?: string; orderNumber?: string; orderTotal?: number; reconciled?: boolean; message?: string };
type Stored = Scope & { id: string; iv: Uint8Array; ciphertext: ArrayBuffer; createdAt: string };
export type QueueEntry = { id: string; createdAt: string; state: State; orderId?: string; orderNumber?: string; orderTotal?: number; reconciled?: boolean; message?: string };

type DbKey = { id: string; key: CryptoKey };
const requestResult = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error("Armazenamento indisponível."));
});
const complete = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onabort = tx.onerror = () => reject(tx.error || new Error("Armazenamento indisponível."));
});
function durableWrite(db: IDBDatabase, store: string): IDBTransaction {
  let tx: IDBTransaction;
  try { tx = db.transaction(store, "readwrite", { durability: "strict" }); }
  catch { throw new Error("Este navegador não confirma gravação durável da fila."); }
  if (tx.durability !== "strict") {
    tx.abort();
    throw new Error("Este navegador não confirma gravação durável da fila.");
  }
  return tx;
}
async function openDb(): Promise<IDBDatabase> {
  if (!globalThis.indexedDB || !globalThis.crypto?.subtle) throw new Error("Armazenamento seguro indisponível.");
  const request = indexedDB.open(databaseName, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("records", { keyPath: "id" });
    request.result.createObjectStore("keys", { keyPath: "id" });
  };
  return new Promise((resolve, reject) => {
    let blocked = false;
    request.onblocked = () => { blocked = true; reject(new Error("Feche outras abas antigas para acessar a fila.")); };
    request.onerror = () => reject(request.error || new Error("Armazenamento indisponível."));
    request.onsuccess = () => { if (blocked) request.result.close(); else resolve(request.result); };
  });
}
async function locked<T>(work: (db: IDBDatabase) => Promise<T>): Promise<T> {
  if (!navigator.locks) throw new Error("Sincronização entre abas indisponível neste navegador.");
  return navigator.locks.request(lockName, { mode: "exclusive" }, async () => {
    const db = await openDb();
    try { return await work(db); } finally { db.close(); }
  });
}
async function getKey(db: IDBDatabase, actorId: string, create: boolean): Promise<CryptoKey> {
  const id = `actor:${actorId}`;
  const tx = db.transaction("keys", "readonly");
  const done = complete(tx);
  const existing = await requestResult(tx.objectStore("keys").get(id)) as DbKey | undefined;
  await done;
  if (existing?.key) return existing.key;
  if (!create) throw new Error("Chave da fila indisponível; reconciliação manual necessária.");
  const records = db.transaction("records", "readonly");
  const recordsDone = complete(records);
  const all = await requestResult(records.objectStore("records").getAll()) as Stored[];
  await recordsDone;
  if (all.some(row => row.actorId === actorId)) throw new Error("Chave da fila indisponível; reconciliação manual necessária.");
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const write = durableWrite(db, "keys");
  write.objectStore("keys").add({ id, key } satisfies DbKey);
  await complete(write);
  return key;
}
const aad = (row: Pick<Stored, "id" | "actorId" | "tenantId" | "area" | "createdAt">) =>
  encoder.encode(JSON.stringify([1, row.id, row.actorId, row.tenantId, row.area, row.createdAt]));
async function seal(key: CryptoKey, row: Pick<Stored, "id" | "actorId" | "tenantId" | "area" | "createdAt">, payload: Payload): Promise<Stored> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(row) }, key, encoder.encode(JSON.stringify(payload)));
  return { ...row, iv, ciphertext };
}
async function unseal(key: CryptoKey, row: Stored): Promise<Payload> {
  const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: row.iv, additionalData: aad(row) }, key, row.ciphertext);
  const payload = JSON.parse(new TextDecoder().decode(raw)) as Payload;
  if (payload.version !== 1 || !["pending", "review", "confirmed"].includes(payload.state) ||
      payload.request?.idempotencyKey !== row.id || payload.request?.payment !== null || payload.request?.cashRegisterId !== null || payload.request?.capacityOverride === true) {
    throw new Error("Registro de fila inválido; reconciliação manual necessária.");
  }
  return payload;
}
async function allRows(db: IDBDatabase, scope: Scope): Promise<Stored[]> {
  const tx = db.transaction("records", "readonly");
  const done = complete(tx);
  const rows = await requestResult(tx.objectStore("records").getAll()) as Stored[];
  await done;
  return rows.filter(row => row.actorId === scope.actorId && row.tenantId === scope.tenantId && row.area === scope.area)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
async function put(db: IDBDatabase, row: Stored, insert = false): Promise<void> {
  const tx = durableWrite(db, "records");
  if (insert) tx.objectStore("records").add(row); else tx.objectStore("records").put(row);
  await complete(tx);
}
function entry(row: Stored, payload: Payload): QueueEntry {
  return { id: row.id, createdAt: row.createdAt, state: payload.state, orderId: payload.orderId, orderNumber: payload.orderNumber, orderTotal: payload.orderTotal, reconciled: payload.reconciled, message: payload.message };
}
export async function enqueueCorePdv(scope: Scope, request: PdvSaleRequest): Promise<QueueEntry> {
  if (request.payment !== null || request.cashRegisterId !== null || request.capacityOverride === true || request.driverId || request.vehicleId || !/^pdv:offline:[0-9a-f-]{36}$/i.test(request.idempotencyKey)) throw new Error("Atendimento não permitido na fila offline.");
  return locked(async db => {
    const rows = await allRows(db, scope);
    if (rows.length >= 100) throw new Error("Limite da fila atingido; reconcilie os registros existentes.");
    const key = await getKey(db, scope.actorId, true);
    const row = { ...scope, id: request.idempotencyKey, createdAt: new Date().toISOString() };
    const payload: Payload = { version: 1, state: "pending", request };
    await put(db, await seal(key, row, payload), true);
    notifyQueueChange();
    return entry(row as Stored, payload);
  });
}
export async function listCorePdvQueue(scope: Scope): Promise<QueueEntry[]> {
  return locked(async db => {
    const rows = await allRows(db, scope);
    if (!rows.length) return [];
    const key = await getKey(db, scope.actorId, false);
    return Promise.all(rows.map(async row => entry(row, await unseal(key, row))));
  });
}
export async function syncCorePdvQueue(scope: Scope, send: (request: PdvSaleRequest) => Promise<Record<string, unknown>>): Promise<QueueEntry[]> {
  return locked(async db => {
    const rows = await allRows(db, scope);
    if (!rows.length) return [];
    const key = await getKey(db, scope.actorId, false);
    let sent = 0;
    for (const row of rows) {
      const payload = await unseal(key, row);
      if (payload.state !== "pending") continue;
      if (sent >= 5) break;
      sent++;
      try {
        const result = await send(payload.request);
        const order = result.order as { id?: unknown; number?: unknown; total?: unknown } | undefined;
        if (!order || typeof order.id !== "string" || typeof order.total !== "number" || !Number.isFinite(order.total) || order.total < 0 || typeof result.reconciled !== "boolean") throw new Error("Confirmação inválida.");
        payload.state = "confirmed";
        payload.orderId = order.id;
        payload.orderTotal = order.total;
        payload.reconciled = result.reconciled;
        if (typeof order.number === "string") payload.orderNumber = order.number;
        delete payload.message;
        await put(db, await seal(key, row, payload));
        notifyQueueChange();
      } catch (error) {
        if (error instanceof CorePdvError && (error.status === 400 || error.status === 409)) {
          payload.state = "review";
          payload.message = error.status === 409 ? "Conflito de chave; revisão manual necessária." : "Dados recusados; revisão manual necessária.";
          await put(db, await seal(key, row, payload));
          notifyQueueChange();
        }
        // No blind retry or claimed success. A later explicit sync uses the
        // same immutable key and body, protected by the server ledger.
        throw error;
      }
    }
    const updated = await allRows(db, scope);
    return Promise.all(updated.map(async row => entry(row, await unseal(key, row))));
  });
}
export async function removeConfirmedCorePdv(scope: Scope, id: string): Promise<void> {
  await locked(async db => {
    const rows = await allRows(db, scope);
    const row = rows.find(candidate => candidate.id === id);
    if (!row) throw new Error("Registro não encontrado.");
    const payload = await unseal(await getKey(db, scope.actorId, false), row);
    if (payload.state !== "confirmed") throw new Error("Somente registros confirmados podem ser removidos.");
    const tx = durableWrite(db, "records");
    tx.objectStore("records").delete(row.id);
    await complete(tx);
    notifyQueueChange();
  });
}
