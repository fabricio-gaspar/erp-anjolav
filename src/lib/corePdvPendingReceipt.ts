import type { CustomerSearchArea } from "./coreCustomerClient";
import type { PdvReceiptRequest } from "./corePdvClient";

const receiptKey = "anjolav-dev-pdv-pending-receipt";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export type PendingReceipt = { actorId: string; tenantId: string; area: CustomerSearchArea; request: PdvReceiptRequest };

export function saveReceipt(receipt: PendingReceipt | null): boolean {
  try { if (receipt) sessionStorage.setItem(receiptKey, JSON.stringify(receipt)); else sessionStorage.removeItem(receiptKey); return true; } catch { return false; }
}
export function loadReceipt(actorId: string | undefined, tenantId: string, area: CustomerSearchArea): PendingReceipt | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(receiptKey) || "null") as PendingReceipt | null;
    if (!value || !actorId || value.actorId !== actorId || value.tenantId !== tenantId || value.area !== area ||
        !value.request || !uuid.test(value.request.orderId) || !uuid.test(value.request.cashRegisterId) ||
        !/^pdv:receipt:[0-9a-f-]{36}$/i.test(value.request.idempotencyKey) ||
        !["ENTRADA", "RETIRADA"].includes(value.request.moment) || !value.request.payment) return null;
    return value;
  } catch { return null; }
}
