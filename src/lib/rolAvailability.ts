interface AvailabilityItem {
  ordemId: string;
  disponivel: boolean;
  pendenciaQualidade?: boolean;
}

/** Readiness must consider the complete ROL, never just the visible filtered rows. */
export function readyOrdersById(items: readonly AvailabilityItem[]): Map<string, boolean> {
  const readiness = new Map<string, boolean>();
  for (const item of items) {
    readiness.set(item.ordemId, item.disponivel && !item.pendenciaQualidade && readiness.get(item.ordemId) !== false);
  }
  return readiness;
}
