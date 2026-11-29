/** Busca páginas ordenadas sem divulgar uma amostra como relatório completo. */
export async function fetchReportPages<T>(
  fetchPage: (from: number, to: number) => Promise<{ rows: T[]; count: number | null }>,
  pageSize = 1000,
  maxRows = 10000,
): Promise<{ rows: T[]; total: number; limited: boolean }> {
  const rows: T[] = [];
  let total: number | null = null;
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const page = await fetchPage(offset, Math.min(offset + pageSize, maxRows) - 1);
    rows.push(...page.rows);
    total = page.count;
    if (page.rows.length < Math.min(pageSize, maxRows - offset) || (total !== null && rows.length >= total)) break;
  }
  // Uma contagem indisponível não garante que o último lote esteja completo.
  const limited = total === null ? rows.length >= maxRows : total > rows.length;
  return { rows, total: total ?? rows.length, limited };
}
