// This guard is not an object store and must not be used to authorize an
// arbitrary physical object ID. A future integration must bind that ID to the
// exact bucket and path checked here, and must authenticate every operation.
// Mutations remain disabled: the current store overwrites and there is no
// transactional link between its files and the application's metadata.
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const orderPath = new RegExp(`^${UUID}/${UUID}/(?:recebimento|avaria|qualidade|documento|outro)/${UUID}\\.(?:jpg|jpeg|png|webp|pdf)$`);
const deliveryPath = new RegExp(`^${UUID}/${UUID}/${UUID}/(?:photo|signature)/${UUID}\\.(?:jpg|jpeg|png|webp)$`);

export function isPrivateStorageReference(bucket, path) {
  if (typeof bucket !== "string" || typeof path !== "string") return false;
  const pattern = bucket === "order-attachments" ? orderPath : bucket === "delivery-evidence" ? deliveryPath : null;
  return Boolean(pattern && pattern.test(path));
}

const readQueries = Object.freeze({
  "order-attachments": `select coalesce(
    auth.uid() = $2::uuid
    and private.current_tenant_id()::text = split_part($1, '/', 1)
    and private.order_attachment_access($1)
    and exists (select 1 from storage.objects where bucket_id = 'order-attachments' and name = $1),
    false) as allowed`,
  "delivery-evidence": `select coalesce(
    auth.uid() = $2::uuid
    and private.current_tenant_id()::text = split_part($1, '/', 1)
    and private.can_access_delivery_evidence($1)
    and exists (select 1 from storage.objects where bucket_id = 'delivery-evidence' and name = $1),
    false) as allowed`,
});

function denied() {
  const error = new Error("Acesso ao arquivo negado.");
  error.code = "storage_access_denied";
  error.status = 403;
  return error;
}

/**
 * Authorization for private order attachments and delivery evidence.
 * authService must be the server's real createAuthService instance; its
 * authenticate callback supplies the validated account and transaction-local
 * database claims. Database/grant errors propagate and never authorize access.
 * Only a read decision is implemented; no storage operation is performed.
 */
export function createStorageAuthorization({ authService } = {}) {
  if (typeof authService?.authenticate !== "function") throw new TypeError("authService.authenticate is required");

  return Object.freeze({
    async authorize({ accessToken, operation, bucket, path } = {}) {
      if (operation !== "read" || !isPrivateStorageReference(bucket, path)) throw denied();
      return authService.authenticate(accessToken, async ({ account, client }) => {
        if (!account?.id || typeof client?.query !== "function") throw denied();
        const result = await client.query(readQueries[bucket], [path, account.id]);
        if (result.rows?.length !== 1 || result.rows[0]?.allowed !== true) throw denied();
        // Returning only the checked logical reference avoids accepting an
        // unrelated caller-supplied physical object identifier as authorized.
        return Object.freeze({ bucket, path });
      }, { readOnly: true });
    },
  });
}
