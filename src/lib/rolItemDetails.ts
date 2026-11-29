const OPERATIONS: Record<string, { label: string; short: string }> = {
  lavagem_passadoria: { label: "Lavagem + Passadoria", short: "L/P" },
  lavagem: { label: "Lavar", short: "L" },
  passadoria: { label: "Passar", short: "P" },
  secagem: { label: "Secar", short: "S" },
  servico: { label: "Serviço especializado", short: "Serv." },
};

// The PDV stores the chosen piece operation in the item observations. The
// order's operation_type is the business area, not the service on the piece.
export function getRolItemOperation(observacoes?: string | null): { label: string; short: string } | null {
  const match = observacoes?.match(/(?:^|[·\n])\s*opera(?:ção|cao)\s*:\s*(lavagem_passadoria|lavagem|passadoria|secagem|servico)\s*(?=·|\n|$)/i);
  return match ? OPERATIONS[match[1].toLowerCase()] ?? null : null;
}

export function formatRolItemDetails(item: {
  cor_item?: string | null;
  marca_item?: string | null;
  avarias?: string | null;
  observacoes?: string | null;
}): string | null {
  const operation = getRolItemOperation(item.observacoes);
  const observations = operation
    ? item.observacoes?.replace(/((?:^|[·\n])\s*opera(?:ção|cao)\s*:\s*)(lavagem_passadoria|lavagem|passadoria|secagem|servico)(?=\s*(?:·|\n|$))/i, `$1${operation.label}`)
    : item.observacoes;
  return [
    item.cor_item?.trim() && `Cor: ${item.cor_item.trim()}`,
    item.marca_item?.trim() && `Marca: ${item.marca_item.trim()}`,
    item.avarias?.trim() && `Avarias: ${item.avarias.trim()}`,
    observations?.trim(),
  ].filter(Boolean).join("\n") || null;
}
