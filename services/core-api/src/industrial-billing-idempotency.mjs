import { ApiError } from "./auth-service.mjs";

// Candidate, not a grant: callers must already be inside the authenticated
// transaction and pass the independently audited authorization boundary.
const conflict = () => new ApiError(409, "billing_conflict", "Chave de faturamento indisponível ou usada com outros dados.");
const unavailable = () => new ApiError(503, "billing_security_unavailable", "Segurança do faturamento indisponível.");
const object = x => x !== null && typeof x === "object" && !Array.isArray(x);

export async function lockBillingCommand(client, { tenantId, actorId, operation, key, request }) {
  if (!['issue', 'receive'].includes(operation) || !object(request)) throw unavailable();
  // A transaction-scoped lock serializes the same key before checking the ledger.
  // The unique constraint is the final duplicate barrier if another writer
  // does not take this advisory lock.
  await client.query("select pg_advisory_xact_lock(hashtextextended($1::text,0))", [`anjolav:industrial-billing:${tenantId}:${operation}:${key}`]);
  const { rows } = await client.query(`select actor_id, request_payload=$4::jsonb as same_request, result_payload
    from private.industrial_billing_command_ledger
    where tenant_id=$1::uuid and operation=$2::text and idempotency_key=$3::text`,
  [tenantId, operation, key, JSON.stringify(request)]);
  if (rows.length > 1) throw unavailable();
  if (!rows.length) return null;
  const row = rows[0];
  if (row.actor_id !== actorId || row.same_request !== true) throw conflict();
  if (!object(row.result_payload) || typeof row.result_payload.id !== "string" || row.result_payload.idempotent !== false) throw unavailable();
  return { ...row.result_payload, idempotent: true };
}

export async function saveBillingCommand(client, { tenantId, actorId, operation, key, request, result }) {
  if (!object(result) || typeof result.id !== "string" || result.idempotent !== false) throw unavailable();
  const inserted = await client.query(`insert into private.industrial_billing_command_ledger
    (tenant_id,operation,idempotency_key,actor_id,request_payload,result_payload)
    values ($1::uuid,$2::text,$3::text,$4::uuid,$5::jsonb,$6::jsonb)`,
  [tenantId, operation, key, actorId, JSON.stringify(request), JSON.stringify(result)]);
  if (inserted.rowCount !== 1) throw unavailable();
}
