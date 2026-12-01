import { useState } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Link, Navigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCoreAuth } from "./CoreAuthProvider";
import { validBillingPeriod } from "@/lib/coreIndustrialBillingClient";

const SIZE = 25;
const money = (value: string | number | null) => value === null ? "—" : `R$ ${String(value).replace(".", ",")}`;
const dateLabel = (value: string | null) => value ? value.slice(0, 10).split("-").reverse().join("/") : "—";
function Pagination({ page, setPage, count, total }: { page: number; setPage: (page: number) => void; count: number; total: number | null }) {
  return <div className="flex items-center gap-3"><Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</Button><span>Página {page}{total !== null ? ` · ${total} resultado(s)` : ""}</span><Button variant="outline" disabled={count < SIZE || (total !== null && page * SIZE >= total)} onClick={() => setPage(page + 1)}>Próxima</Button></div>;
}
function BillingWorkspace({ tenantId, cacheScope }: { tenantId: string; cacheScope: string }) {
  const auth = useCoreAuth();
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [period, setPeriod] = useState<{ start: string; end: string } | null>(null);
  const [error, setError] = useState("");
  const [clientPage, setClientPage] = useState(1);
  const [invoicePage, setInvoicePage] = useState(1);
  const [rollPage, setRollPage] = useState(1);
  const [client, setClient] = useState<{ id: string; name: string } | null>(null);
  const input = { tenantId, start: period?.start ?? "", end: period?.end ?? "", size: SIZE };
  const clients = useQuery({ queryKey: ["core-billing-clients", cacheScope, tenantId, period, clientPage], enabled: !!period, retry: false, queryFn: ({ signal }) => auth.industrialBilling(api => api.clients({ ...input, page: clientPage }, signal)) });
  const invoices = useQuery({ queryKey: ["core-billing-invoices", cacheScope, tenantId, period, invoicePage], enabled: !!period, retry: false, queryFn: ({ signal }) => auth.industrialBilling(api => api.invoices({ ...input, page: invoicePage }, signal)) });
  const rolls = useQuery({ queryKey: ["core-billing-rolls", cacheScope, tenantId, period, client?.id, rollPage], enabled: !!period && !!client, retry: false, queryFn: ({ signal }) => {
    if (!client) throw new Error("Selecione um cliente.");
    return auth.industrialBilling(api => api.rolls({ ...input, clientId: client.id, page: rollPage }, signal));
  } });
  function search(event: React.FormEvent) {
    event.preventDefault();
    if (!validBillingPeriod(start, end)) { setError("Informe um período válido de até 366 dias."); return; }
    setError(""); setClient(null); setClientPage(1); setInvoicePage(1); setRollPage(1);
    if (period?.start === start && period.end === end && clientPage === 1 && invoicePage === 1) { void clients.refetch(); void invoices.refetch(); }
    else setPeriod({ start, end });
  }
  return <div className="space-y-6">
    <form onSubmit={search} className="flex flex-wrap items-end gap-3 rounded-xl border p-4"><label>De<Input type="date" value={start} onChange={e => setStart(e.target.value)} required /></label><label>Até<Input type="date" value={end} onChange={e => setEnd(e.target.value)} required /></label><Button>Consultar</Button>{error && <p role="alert">{error}</p>}</form>
    {period && <><section className="space-y-3 rounded-xl border p-4"><h2 className="text-lg font-semibold">Clientes e ROLs</h2><p>A consulta é preliminar. Emissão e recebimento ainda não estão disponíveis nesta tela.</p>
      {clients.isPending ? <p role="status">Carregando clientes…</p> : clients.isError ? <div role="alert">Não foi possível consultar clientes. <Button variant="outline" onClick={() => void clients.refetch()}>Tentar novamente</Button></div> : <><div className="divide-y">{clients.data.items.length === 0 && <p>Nenhum cliente encontrado neste período.</p>}{clients.data.items.map(item => <div className="flex flex-wrap items-center gap-3 py-3" key={item.cliente_id}><div className="flex-1"><strong>{item.razao_social}</strong><p>{item.movimentos} movimento(s) · {item.faturaveis} sem impedimento preliminar · {money(item.valor_faturavel)}</p></div><Button variant="outline" onClick={() => { setClient({ id: item.cliente_id, name: item.razao_social }); setRollPage(1); }}>Ver ROLs</Button></div>)}</div><Pagination page={clientPage} setPage={setClientPage} count={clients.data.items.length} total={clients.data.total} /></>}
      {client && <div className="space-y-3 border-t pt-4"><h3 className="font-semibold">ROLs · {client.name}</h3>{rolls.isPending ? <p role="status">Carregando ROLs…</p> : rolls.isError ? <div role="alert">Não foi possível consultar ROLs. <Button variant="outline" onClick={() => void rolls.refetch()}>Tentar novamente</Button></div> : <><div className="divide-y">{rolls.data.items.length === 0 && <p>Nenhum ROL encontrado nesta página.</p>}{rolls.data.items.map((item, index) => <div className="py-3" key={`${item.ordem_id}:${index}`}><strong>ROL {item.numero}</strong> · {dateLabel(item.data_retirada)} · {money(item.valor_total)}<p>{item.motivo_bloqueio || "Sem impedimento preliminar; sujeito a validações adicionais"} · {item.status}</p></div>)}</div><Pagination page={rollPage} setPage={setRollPage} count={rolls.data.items.length} total={rolls.data.total} /></>}</div>}
    </section><section className="space-y-3 rounded-xl border p-4"><h2 className="text-lg font-semibold">Faturas no período</h2>{invoices.isPending ? <p role="status">Carregando faturas…</p> : invoices.isError ? <div role="alert">Não foi possível consultar faturas. <Button variant="outline" onClick={() => void invoices.refetch()}>Tentar novamente</Button></div> : <><div className="divide-y">{invoices.data.items.length === 0 && <p>Nenhuma fatura encontrada nesta página.</p>}{invoices.data.items.map(item => <div className="py-3" key={item.id}><strong>{item.razao_social}</strong> · {dateLabel(item.periodo_inicio)} a {dateLabel(item.periodo_fim)}<p>Total {money(item.valor_total)} · pago {money(item.valor_pago)} · {item.status_pagamento || item.status} · vencimento {dateLabel(item.data_vencimento)}</p></div>)}</div><Pagination page={invoicePage} setPage={setInvoicePage} count={invoices.data.items.length} total={invoices.data.total} /></>}</section></>}
  </div>;
}
export default function CoreIndustrialBilling() {
  const auth = useCoreAuth();
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }));
  if (auth.state.phase !== "authenticated") return <Navigate to="/login" replace />;
  const tenantId = auth.state.context?.securityContext.tenantId;
  if (typeof tenantId !== "string" || !auth.state.cacheScope) return <main role="alert" className="p-6">Empresa da sessão indisponível.</main>;
  return <main className="mx-auto max-w-5xl space-y-5 p-5"><header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">Faturamento industrial</h1><p>Consulta de clientes, ROLs e faturas no ambiente DEV.</p></div><Button asChild variant="outline"><Link to="/dev/inicio">Início</Link></Button></header><QueryClientProvider client={queryClient}><BillingWorkspace key={`${auth.state.cacheScope}:${tenantId}`} tenantId={tenantId} cacheScope={auth.state.cacheScope} /></QueryClientProvider></main>;
}
