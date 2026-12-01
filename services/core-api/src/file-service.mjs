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
    async listOrderAttachments({ accessToken, orderId } = {}) {
      if (typeof accessToken !== "string" || !accessToken || typeof orderId !== "string" || !UUID.test(orderId)) throw denied();
      return authService.authenticate(accessToken, async ({ account, client }) => {
        if (!account?.id || typeof client?.query !== "function") throw denied();
        const { rows: [security] } = await client.query(`
          select current_user = 'anjolav_api' as api_role,
                 row_security_active(to_regclass('public.ordem_anexos')) as attachments_rls,
                 auth.uid() = $1::uuid as actor`, [account.id]);
        if (security?.api_role !== true || security?.attachments_rls !== true || security?.actor !== true) throw denied();
        const { rows } = await client.query(`
          select a.id::text as id, a.ordem_servico_id::text as ordem_servico_id, a.categoria, a.nome_arquivo,
                 a.descricao, a.object_path, a.content_type, a.size_bytes::integer as size_bytes, a.created_at,
                 f.object_id, f.tenant_id as object_tenant_id, f.bucket_id, f.name as object_name,
                 f.object_version, f.size_bytes as object_size
          from public.ordem_anexos a
          left join lateral private.anjolav_lock_authorized_file('order-attachments', a.object_path, $2::uuid) f on true
          where current_user = 'anjolav_api' and auth.uid() = $2::uuid
            and row_security_active(to_regclass('public.ordem_anexos'))
            and a.tenant_id = private.current_tenant_id() and a.ordem_servico_id = $1::uuid
            and split_part(a.object_path, '/', 1) = a.tenant_id::text
            and split_part(a.object_path, '/', 2) = a.ordem_servico_id::text
            and private.order_attachment_access(a.object_path)
          order by a.created_at desc, a.id desc limit 101`, [orderId, account.id]);
        if (rows.length > 100) throw new Error("Limite de anexos excedido.");
        const items = rows.map((row) => {
          if (typeof row.id !== "string" || !UUID.test(row.id) || row.ordem_servico_id !== orderId ||
              typeof row.object_id !== "string" || !UUID.test(row.object_id) ||
              typeof row.object_tenant_id !== "string" || !UUID.test(row.object_tenant_id) ||
              row.bucket_id !== "order-attachments" || row.object_name !== row.object_path ||
              !isPrivateStorageReference(row.bucket_id, row.object_path) ||
              row.object_path.split("/", 1)[0] !== row.object_tenant_id) throw denied();
          const expected = catalog.lookup({ objectId: row.object_id, tenantId: row.object_tenant_id, bucket: row.bucket_id, path: row.object_path });
          if (!expected || typeof expected.objectVersion !== "string" || !expected.objectVersion ||
              row.object_version !== expected.objectVersion || row.object_size !== String(expected.sizeBytes) ||
              row.size_bytes !== expected.sizeBytes) throw denied();
          const { id, ordem_servico_id, categoria, nome_arquivo, descricao, object_path, content_type, size_bytes, created_at } = row;
          return { id, ordem_servico_id, categoria, nome_arquivo, descricao, object_path, content_type, size_bytes, created_at };
        });
        return { items };
      }, { readOnly: true });
    },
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
