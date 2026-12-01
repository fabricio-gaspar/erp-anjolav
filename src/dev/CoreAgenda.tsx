import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { addDays, format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AgendaEventCard } from "@/components/agenda/AgendaEventCard";
import { Button } from "@/components/ui/button";
import type { Agendamento } from "@/hooks/useAgendamentos";
import type { CustomerSearchArea } from "@/lib/coreCustomerClient";
import { useCoreAuth } from "./CoreAuthProvider";

const nothing = () => {};
function Calendar({ tenantId, area }: { tenantId: string; area: CustomerSearchArea }) {
  const auth = useCoreAuth();
  const [params] = useSearchParams();
  const [start, setStart] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [pending, setPending] = useState(params.get("pendentes") === "1");
  const [type, setType] = useState<"todos" | "retirada" | "entrega">(params.get("tipo") === "retirada" ? "retirada" : params.get("tipo") === "entrega" ? "entrega" : "todos");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Agendamento[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Agendamento | null>(null);
  const end = format(addDays(parseISO(start), 29), "yyyy-MM-dd");
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setItems([]); setHasMore(false); setSelected(null);
    void auth.agenda(client => client.appointments({ tenantId, area, start, end, pendingOnly: pending, type: type === "todos" ? null : type, page }, controller.signal)).then(result => {
      if (!controller.signal.aborted) { setItems(result.items); setHasMore(result.hasMore); }
    }, caught => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "Consulta indisponível."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
    // Provider methods are recreated on render; cacheScope changes when the session changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, area, start, end, pending, type, page, auth.state.cacheScope]);
  const visible = items;
  return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">Consulta dos agendamentos gravados. Criação, alterações, confirmação de retirada, rotas e projeções de recorrência ainda não estão disponíveis nesta API.</p>
    <div className="flex flex-wrap items-end gap-3">
      <Button variant="outline" onClick={() => { setStart(format(addDays(parseISO(start), -30), "yyyy-MM-dd")); setPage(1); }}>Anterior</Button>
      <label className="text-sm">Início<input className="block rounded border bg-background p-2" type="date" value={start} onChange={e => { if (e.target.value) { setStart(e.target.value); setPage(1); } }} /></label>
      <Button variant="outline" onClick={() => { setStart(format(addDays(parseISO(start), 30), "yyyy-MM-dd")); setPage(1); }}>Próximos 30 dias</Button>
      <label className="text-sm">Tipo<select className="block rounded border bg-background p-2" value={type} onChange={e => { setType(e.target.value as "todos" | "retirada" | "entrega"); setPage(1); }}><option value="todos">Todos</option><option value="retirada">Retirada</option><option value="entrega">Entrega</option></select></label>
      <label className="text-sm"><input type="checkbox" checked={pending} onChange={e => { setPending(e.target.checked); setPage(1); }} /> Somente pendentes</label>
    </div>
    <p className="text-sm">{format(parseISO(start), "dd MMM", { locale: ptBR })} – {format(parseISO(end), "dd MMM yyyy", { locale: ptBR })} · Página {page}</p>
    {loading && <p>Carregando agenda…</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {!loading && !error && visible.length === 0 && <p>Nenhum agendamento nesta página.</p>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{visible.map(item => <div key={item.id} className="space-y-1 rounded border p-2"><p className="text-sm font-medium">{format(parseISO(item.data), "dd/MM/yyyy")}</p><AgendaEventCard agendamento={item} readOnly onViewDetails={setSelected} onMarkCompleted={nothing} onCancel={nothing} onReschedule={nothing} onAssignDriver={nothing} onAddObservation={nothing} /></div>)}</div>
    <div className="flex gap-2"><Button variant="outline" disabled={loading || page === 1} onClick={() => setPage(p => p - 1)}>Página anterior</Button><Button variant="outline" disabled={loading || !hasMore} onClick={() => setPage(p => p + 1)}>Próxima página</Button></div>
    {selected && <section className="rounded border p-4" aria-label="Detalhes do agendamento"><div className="flex justify-between"><h2 className="font-semibold">{selected.cliente?.razao_social}</h2><Button variant="ghost" onClick={() => setSelected(null)}>Fechar</Button></div><p>{selected.tipo === "retirada" ? "Retirada" : "Entrega"} · {selected.data} {selected.horario?.slice(0, 5)} · {selected.status || "sem situação"}</p><p>Motorista: {selected.motorista?.nome || "não informado"}</p><p>Observações: {selected.observacoes || "nenhuma"}</p></section>}
  </div>;
}
export default function CoreAgenda({ initialArea }: { initialArea?: CustomerSearchArea }) {
  const auth = useCoreAuth();
  const [area, setArea] = useState<CustomerSearchArea>(initialArea ?? "residencial");
  const tenantId = auth.state.context?.securityContext.tenantId;
  if (typeof tenantId !== "string") return <main role="alert" className="p-6">Empresa da sessão indisponível.</main>;
  return <main className="mx-auto max-w-6xl space-y-4 p-5"><header className="flex items-center justify-between"><h1 className="text-2xl font-bold">Agenda</h1><Button asChild variant="outline"><Link to="/dev/inicio">Início</Link></Button></header>
    {!initialArea && <label className="text-sm">Área<select className="ml-2 rounded border bg-background p-2" value={area} onChange={e => setArea(e.target.value as CustomerSearchArea)}><option value="residencial">Doméstico</option><option value="industrial">Industrial</option></select></label>}
    <Calendar key={`${auth.state.cacheScope}:${tenantId}:${area}`} tenantId={tenantId} area={area} />
  </main>;
}
