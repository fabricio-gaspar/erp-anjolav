import { createContext, useContext } from "react";
import type { CustomerSearchInput, CustomerSearchResult } from "@/lib/coreCustomerClient";

export type PdvCustomerApiSession = {
  employeeId: string;
  tenantId: string;
  expiresAt: number;
  cacheScope: string;
  offlineAreas: string[];
  search: (input: CustomerSearchInput, signal?: AbortSignal) => Promise<CustomerSearchResult>;
};

export const PdvCustomerApiContext = createContext<PdvCustomerApiSession | null>(null);
export const usePdvCustomerApiSession = () => useContext(PdvCustomerApiContext);
