import { createHash } from "node:crypto";
import { isPrivateStorageReference } from "./storage-authorization.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function denied() {
  const error = new Error("Acesso ao arquivo negado.");
  error.code = "storage_access_denied";
  error.status = 403;
  return error;
}

// Physical objects for this service must be provisioned by a trusted future
// importer using precisely this versioned, length-unambiguous encoding. The
// key is not the path or a caller-supplied ID. A change to any member produces
// a different key. Provisioning and removal are intentionally not exposed.
export function physicalKey({ objectId, tenantId, bucket, path }) {
  const binding = JSON.stringify(["anjolav-private-file-v1", objectId, tenantId, bucket, path]);
  return `file-v1-${createHash("sha256").update(binding, "utf8").digest("hex")}`;
}

/**
 * Server-side read layer, not an HTTP endpoint. Dependencies must be the real
 * trusted auth service and private object store. The store's contents and its
 * directory must be writable only by trusted provisioning code; the existing
 * object store itself does not authenticate writes or enforce immutability.
 *
 * The dedicated database function checks authorization and returns the exact
 * identity while holding FOR SHARE in the authenticated transaction. It uses a
 * restricted, RLS-bound owner; failures never fall back to unlocked reads. This layer
 * does not synchronize external writers to the physical store or guarantee
 * immediate revocation of other authorization data changed concurrently.
 */
export function createFileService({ authService, objectStore, catalog } = {}) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate is required");
  if (typeof objectStore?.read !== "function") throw new TypeError("objectStore.read is required");
  if (typeof catalog?.lookup !== "function") throw new TypeError("catalog.lookup is required");

  return Object.freeze({
    async read({ accessToken, bucket, path } = {}) {
      // Capture immutable primitives before entering either authorization step.
      if (typeof accessToken !== "string" || !accessToken || !isPrivateStorageReference(bucket, path)) throw denied();
      return authService.authenticate(accessToken, async ({ account, client }) => {
        if (!account?.id || typeof client?.query !== "function") throw denied();
        const result = await client.query(
          "select object_id, tenant_id, bucket_id, name, object_version, size_bytes from private.anjolav_lock_authorized_file($1::text, $2::text, $3::uuid)",
          [bucket, path, account.id],
        );
        const row = result.rows?.length === 1 ? result.rows[0] : null;
        if (typeof row?.object_id !== "string" || !UUID.test(row.object_id) ||
            typeof row.tenant_id !== "string" || !UUID.test(row.tenant_id) ||
            row.tenant_id !== path.split("/", 1)[0] || row.bucket_id !== bucket || row.name !== path) throw denied();
        const binding = Object.freeze({ objectId: row.object_id, tenantId: row.tenant_id, bucket, path });
        const expected = catalog.lookup(binding);
        // Null/empty versions do not identify immutable object contents.
        if (!expected || typeof expected.objectVersion !== "string" || !expected.objectVersion ||
            row.object_version !== expected.objectVersion || row.size_bytes !== String(expected.sizeBytes)) throw denied();
        const bytes = await objectStore.read(physicalKey(binding));
        if (!Buffer.isBuffer(bytes)) throw new TypeError("objectStore.read must return a Buffer");
        if (bytes.length !== expected.sizeBytes || createHash("sha256").update(bytes).digest("hex") !== expected.sha256) {
          const error = new Error("Integridade do arquivo indisponível.");
          error.code = "private_file_integrity";
          throw error;
        }
        return bytes;
      }, { readOnly: true });
    },
  });
}
