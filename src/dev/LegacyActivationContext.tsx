import { createContext, useContext, type ReactNode } from "react";
import type { ActivationSecret } from "./adminActivationFragment";

const SecretContext = createContext<ActivationSecret | null>(null);
export function LegacyActivationProvider({ secret, children }: { secret: ActivationSecret | null; children: ReactNode }) {
  return <SecretContext.Provider value={secret}>{children}</SecretContext.Provider>;
}
export const useLegacyActivationSecret = () => useContext(SecretContext);
