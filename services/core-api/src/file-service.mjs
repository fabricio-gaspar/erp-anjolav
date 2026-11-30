import { createHash } from "node:crypto";
import { createStorageAuthorization } from "./storage-authorization.mjs";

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
 * The guard runs inside the same authenticated transaction as the row lookup.
 * Its decision and the exact object identity are obtained in one SQL statement,
 * then the row is held FOR SHARE until the store read and transaction finish.
 * PostgreSQL requires suitable grants and RLS policies for that lock; failures
 * propagate and must never be handled by retrying without the lock. This layer
 * does not synchronize external writers to the physical store or guarantee
 * immediate revocation of other authorization data changed concurrently.
 */
export function createFileService({ authService, objectStore } = {}) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate is required");
  if (typeof objectStore?.read !== "function") throw new TypeError("objectStore.read is required");

  return Object.freeze({
    async read({ accessToken, bucket, path } = {}) {
      // Capture immutable primitives before entering either authorization step.
      if (typeof accessToken !== "string" || !accessToken || typeof bucket !== "string" || typeof path !== "string") throw denied();
      return authService.authenticate(accessToken, async ({ account, client }) => {
        if (!account?.id || typeof client?.query !== "function") throw denied();
        let binding;
        let calls = 0;
        // Reuse the existing guard without opening a second transaction (the
        // authentication service locks the account row in its transaction).
        const guard = createStorageAuthorization({ authService: {
          async authenticate(token, callback) {
            if (token !== accessToken || ++calls !== 1) throw denied();
            return callback({ account, client: {
              async query(sql, params) {
                if (binding || !Array.isArray(params) || params.length !== 2 || params[0] !== path || params[1] !== account.id) throw denied();
                const result = await client.query(`
                  with decision as materialized (${sql}),
                  locked_object as materialized (
                    select o.id::text as object_id, o.bucket_id, o.name,
                           private.current_tenant_id()::text as tenant_id
                    from storage.objects o
                    where o.bucket_id = $3 and o.name = $1
                      and split_part(o.name, '/', 1) = private.current_tenant_id()::text
                    for share of o
                  )
                  select decision.allowed, locked_object.object_id, locked_object.tenant_id,
                         locked_object.bucket_id, locked_object.name
                  from decision left join locked_object on true`, [...params, bucket]);
                const row = result.rows?.length === 1 ? result.rows[0] : null;
                if (row?.allowed !== true || typeof row.object_id !== "string" || !UUID.test(row.object_id) ||
                    typeof row.tenant_id !== "string" || !UUID.test(row.tenant_id) ||
                    row.tenant_id !== path.split("/", 1)[0] || row.bucket_id !== bucket || row.name !== path) throw denied();
                binding = Object.freeze({ objectId: row.object_id, tenantId: row.tenant_id, bucket, path });
                return { rows: [{ allowed: true }] };
              },
            } });
          },
        } });
        const checked = await guard.authorize({ accessToken, operation: "read", bucket, path });
        if (calls !== 1 || !binding || checked?.bucket !== bucket || checked?.path !== path) throw denied();
        const bytes = await objectStore.read(physicalKey(binding));
        if (!Buffer.isBuffer(bytes)) throw new TypeError("objectStore.read must return a Buffer");
        return bytes;
      }, { readOnly: true });
    },
  });
}
