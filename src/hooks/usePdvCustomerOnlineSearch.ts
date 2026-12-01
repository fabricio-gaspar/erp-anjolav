import { useQuery } from "@tanstack/react-query";
import type { CustomerSearchArea, CustomerSearchItem } from "@/lib/coreCustomerClient";

export type PdvCustomerOnlineSearch = (input: {
  tenantId: string;
  area: CustomerSearchArea;
  term: string;
}, signal: AbortSignal) => Promise<CustomerSearchItem[]>;

/** Online portion of the PDV lookup; transport and identity come from the caller. */
export function usePdvCustomerOnlineSearch({ actorId, tenantId, area, term, enabled, search, staleTimeMs = 30_000, cacheScope, gcTimeMs }: {
  actorId?: string;
  tenantId?: string;
  area: string;
  term: string;
  enabled: boolean;
  search: PdvCustomerOnlineSearch;
  staleTimeMs?: number;
  cacheScope?: string;
  gcTimeMs?: number;
}) {
  return useQuery({
    queryKey: cacheScope
      ? ["client-directory", "pdv", actorId, tenantId, area, term, "core-api", cacheScope]
      : ["client-directory", "pdv", actorId, tenantId, area, term],
    enabled: enabled && Boolean(actorId && tenantId && area !== "central" && term),
    staleTime: staleTimeMs,
    ...(gcTimeMs !== undefined ? { gcTime: gcTimeMs } : {}),
    queryFn: async ({ signal }) => {
      if (!actorId || !tenantId || (area !== "residencial" && area !== "industrial") || !term) return [];
      return search({ tenantId, area, term }, signal);
    },
  });
}
