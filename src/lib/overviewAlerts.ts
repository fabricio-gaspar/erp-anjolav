const businessClock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Sao_Paulo",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  hourCycle: "h23",
});

export function getBusinessMinute(value: Date) {
  return businessClock.format(value).replace(" ", "T");
}

export function readClosingTime(value: string | null | undefined) {
  return /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value ?? "") ? value?.slice(0, 5) ?? null : null;
}

export function getCashClosingState(openedAt: string | null | undefined, time: string | null, now: Date) {
  if (!openedAt) return "closed";
  if (!time) return "unscheduled";
  const opened = new Date(openedAt);
  if (!Number.isFinite(opened.getTime())) return "unscheduled";
  const planned = getBusinessMinute(opened).slice(0, 10) + "T" + time;
  return getBusinessMinute(now) >= planned ? "overdue" : "open";
}

export function cashClosingDifference(summary: Record<string, unknown> | null | undefined, total: number | null) {
  const cents = ["dinheiro", "pix", "cartao_credito", "cartao_debito", "outros"].reduce((sum, method) => {
    const amount = Number(summary?.[`diferenca_${method}`] ?? 0);
    return Number.isFinite(amount) ? sum + Math.abs(Math.round(amount * 100)) : sum;
  }, 0);
  const reported = Number(total ?? 0);
  return Math.max(cents, Number.isFinite(reported) ? Math.abs(Math.round(reported * 100)) : 0) / 100;
}

export function billingClosingLink(clientId: string, start: string, end: string, pdv = false) {
  const path = pdv ? "/pdv/industrial/lancamentos" : "/admin/financeiro/lancamentos";
  return path + "?" + new URLSearchParams({
    tab: "periodo",
    cliente: clientId,
    inicio: start,
    fim: end,
  });
}
