import type { WorkspaceArea } from "@/lib/appRoutes";

export type DueBucket = "atrasado" | "hoje" | "proximo";

export interface DueTotals {
  total: number;
  valor: number;
}

export type DueSummary = Record<DueBucket, DueTotals>;

export function readDueSummary(value: unknown): DueSummary | undefined {
  if (!value || typeof value !== "object") return undefined;
  const row = value as Partial<DueSummary>;
  if (!row.atrasado || !row.hoje || !row.proximo) return undefined;
  if (Object.values(row).some(item => !Number.isFinite(item?.total) || !Number.isFinite(item?.valor))) return undefined;
  return { atrasado: row.atrasado, hoje: row.hoje, proximo: row.proximo };
}

export function offsetOverviewDate(date: string, days: number) {
  const utc = new Date(`${date}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

export function overviewDateRange(today: string, bucket: DueBucket) {
  if (bucket === "atrasado") return { end: offsetOverviewDate(today, -1) };
  if (bucket === "hoje") return { start: today, end: today };
  return { start: offsetOverviewDate(today, 1), end: offsetOverviewDate(today, 7) };
}

export function overviewLink(path: string, area: WorkspaceArea, params: Record<string, string | undefined> = {}) {
  const query = new URLSearchParams();
  if (area !== "central") query.set("operacao", area === "residencial" ? "domestico" : area);
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  return query.size ? `${path}?${query}` : path;
}
