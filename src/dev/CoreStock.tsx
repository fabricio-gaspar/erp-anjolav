import { useEffect, useRef, useState, type FormEvent } from "react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { StockArea, StockMovement, StockRow } from "@/lib/coreStockClient";
import { getCanonicalPdvPath } from "@/lib/authorization";
import { getPdvReturnNavigation } from "@/lib/pdvNavigation";
import { useCoreAuth } from "./CoreAuthProvider";
import { corePdvEnabled } from "./coreDevMode";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PENDING_KEY = "anjolav-core-stock-pending-v1";
const PAGE_SIZE = 25;
type Pending = { employeeId: string; command: StockMovement };
const isObject = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === "object" && !Array.isArray(x);
function readPending(): Pending | "unavailable" | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (raw === null) return null;
    const data: unknown = JSON.parse(raw);
    if (!isObject(data) || typeof data.employeeId !== "string" || !UUID.test(data.employeeId) || !isObject(data.command)) return "unavailable";
    const c = data.command;
    if (typeof c.tenantId !== "string" || !UUID.test(c.tenantId) || !["industrial", "residencial", "central"].includes(String(c.area)) ||
        typeof c.productId !== "string" || !UUID.test(c.productId) || typeof c.locationId !== "string" || !UUID.test(c.locationId) ||
        (c.type !== "entrada" && c.type !== "saida") || typeof c.quantity !== "string" || !/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/.test(c.quantity) || Number(c.quantity) <= 0 ||
        typeof c.reason !== "string" || c.reason.trim().length < 3 || c.reason.length > 500 || typeof c.idempotencyKey !== "string" || !/^[A-Za-z0-9:._-]{8,150}$/.test(c.idempotencyKey)) return "unavailable";
    return { employeeId: data.employeeId, command: c as StockMovement };
  } catch { return "unavailable"; }
}
function savePending(value: Pending | null): boolean {
  try {
    if (value) sessionStorage.setItem(PENDING_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(PENDING_KEY);
    return true;
  } catch { return false; }
}
const online = () => typeof navigator !== "undefined" && navigator.onLine === true;
const field = "block w-full rounded border bg-background p-2 text-sm";
const amount = (value: string) => value.replace(".", ",");

function StockContent({ tenantId, employeeId, sessionScope, area, pdv }: { tenantId: string; employeeId: string; sessionScope: string; area: StockArea; pdv: boolean }) {
  const auth = useCoreAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const back = area === "central"
    ? { to: "/dev/inicio", label: "Voltar ao início" }
    : getPdvReturnNavigation(corePdvEnabled() ? state : null, area);
  const queryClient = useQueryClient();
  const [input, setInput] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [selected, setSelected] = useState<StockRow | null>(null);
  const [type, setType] = useState<"entrada" | "saida">("entrada");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<Pending | "unavailable" | null>(readPending);
  const [reconciled, setReconciled] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [connected, setConnected] = useState(online);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const scope = { tenantId, area };
  useEffect(() => {
    const update = () => setConnected(online());
    window.addEventListener("online", update); window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  const stock = useQuery({
    queryKey: ["core-stock", sessionScope, tenantId, area, term, page], retry: false, gcTime: 0, staleTime: 0,
    queryFn: ({ signal }) => auth.stock(client => client.search({ ...scope, term, page, pageSize: PAGE_SIZE }, signal)),
  });
  const history = useQuery({
    queryKey: ["core-stock-history", sessionScope, tenantId, area, historyPage], retry: false, gcTime: 0, staleTime: 0,
    queryFn: ({ signal }) => auth.stock(client => client.history({ ...scope, term: "", page: historyPage, pageSize: PAGE_SIZE }, signal)),
  });
  const invalidate = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ["core-stock", sessionScope] }),
    queryClient.invalidateQueries({ queryKey: ["core-stock-history", sessionScope] }),
  ]);
  async function send(item: Pending) {
    if (lock.current) return;
    if (!online()) { setConnected(false); setError("Sem conexão. A movimentação não foi enviada."); return; }
    if (item.employeeId !== employeeId || item.command.tenantId !== tenantId || item.command.area !== area) { setError("A operação pendente pertence a outro contexto de acesso. Confira-a antes de liberar novas movimentações."); return; }
    if (!savePending(item)) { setPending("unavailable"); setError("Não foi possível guardar a referência da operação; movimentações bloqueadas."); return; }
    setPending(item); setReconciled(false); setError(""); setMessage(""); lock.current = true; setBusy(true);
    try {
      const receipt = await auth.stock(client => client.move(item.command));
      if (!savePending(null)) { setPending("unavailable"); setError("A API confirmou o registro, mas não foi possível limpar a referência local. Confira antes de continuar."); return; }
      setPending(null); setSelected(null); setQuantity(""); setReason("");
      setMessage(`${receipt.idempotent ? "Movimentação já registrada" : "Movimentação registrada"}. Saldo no local: ${amount(receipt.after)}.`);
      void invalidate();
    } catch (caught) {
      setSelected(null);
      setError(`${caught instanceof Error ? caught.message : "Não foi possível concluir a movimentação."} A referência foi mantida; confirme repetindo exatamente a mesma solicitação ou confira o histórico antes de liberar.`);
    } finally { lock.current = false; setBusy(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current || pending || !selected || !selected.product_active || !selected.location_active) return;
    const normalized = quantity.trim().replace(",", ".");
    if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/.test(normalized) || Number(normalized) <= 0 || reason.trim().length < 3 || reason.trim().length > 500) {
      setError("Informe quantidade positiva com até três casas decimais e motivo de 3 a 500 caracteres."); return;
    }
    if (type === "saida" && Number(normalized) > Number(selected.quantity)) { setError("A quantidade excede o saldo apresentado para este local; atualize a consulta."); return; }
    if (!globalThis.crypto?.randomUUID) { setError("Identificação segura da operação indisponível; movimentações bloqueadas."); return; }
    void send({ employeeId, command: { ...scope, productId: selected.product_id, locationId: selected.location_id, type,
      quantity: normalized, reason: reason.trim(), idempotencyKey: `stock:${crypto.randomUUID()}` } });
  }
  function selectArea(value: StockArea) {
    if (value === "central") navigate("/admin/estoque");
    else navigate(pdv ? `${getCanonicalPdvPath(value)}/estoque` : `/${value}/estoque`);
  }
  const pageCount = Math.max(1, Math.ceil((stock.data?.total || 0) / PAGE_SIZE));
  const historyCount = Math.max(1, Math.ceil((history.data?.total || 0) / PAGE_SIZE));
  return <main className="mx-auto max-w-6xl space-y-5 p-5 text-foreground">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">Estoque</h1><p className="text-sm text-muted-foreground">Insumos, saldos e movimentações por local.</p></div><Button variant="outline" disabled={busy} onClick={() => navigate(back.to)}>{back.label}</Button></header>
    <label className="block max-w-xs text-sm font-medium">Área<select className={field} value={area} disabled={busy} onChange={event => selectArea(event.target.value as StockArea)}><option value="residencial">Residencial</option><option value="industrial">Industrial</option><option value="central">Central</option></select></label>
    {!connected && <p role="status" className="rounded border p-3">Sem conexão. Movimentações não são enfileiradas offline.</p>}
    {error && <p role="alert" className="rounded border border-destructive p-3 text-destructive">{error}</p>}
    {message && <p role="status" className="rounded border p-3">{message}</p>}
    {pending && <section role="alert" className="space-y-3 rounded border border-amber-600 p-3">
      <p>Há uma movimentação pendente de confirmação. Novas movimentações estão bloqueadas.</p>
      {pending !== "unavailable" && <p className="text-sm">Área {pending.command.area} · {pending.command.type} · quantidade {amount(pending.command.quantity)} · insumo {pending.command.productId} · local {pending.command.locationId} · referência {pending.command.idempotencyKey}</p>}
      {pending !== "unavailable" && pending.employeeId === employeeId && pending.command.tenantId === tenantId && pending.command.area === area && <Button type="button" variant="outline" disabled={busy || !connected} onClick={() => void send(pending)}>Confirmar com a mesma solicitação</Button>}
      <p className="text-sm">Se não for possível confirmar, confira a operação e o histórico por fonte confiável antes de liberar.</p>
      <label className="block text-sm"><input type="checkbox" checked={reconciled} onChange={event => setReconciled(event.target.checked)} /> Conferi o resultado da movimentação.</label>
      <Button type="button" variant="outline" disabled={!reconciled || busy} onClick={() => { if (savePending(null)) { setPending(null); setReconciled(false); setError(""); void invalidate(); } else setError("Não foi possível limpar a referência local."); }}>Liberar após conferência</Button>
    </section>}
    <section className="space-y-3 rounded-lg border p-4"><h2 className="text-lg font-bold">Insumos por local</h2>
      <form className="flex gap-2" onSubmit={event => { event.preventDefault(); setSelected(null); const next = input.trim(); if (next === term && page === 1) void stock.refetch(); else { setPage(1); setTerm(next); } }}><Input aria-label="Buscar insumo ou local" value={input} maxLength={80} onChange={event => setInput(event.target.value)} placeholder="Buscar insumo ou local" /><Button>Buscar</Button></form>
      {stock.isPending ? <p role="status">Carregando estoque…</p> : stock.isError ? <div role="alert"><p>Não foi possível consultar o estoque ou você não tem acesso nesta área.</p><Button variant="outline" onClick={() => void stock.refetch()}>Tentar novamente</Button></div> : !stock.data?.items.length ? <p>Nenhum insumo vinculado encontrado para esta área.</p> : <Table><TableHeader><TableRow><TableHead>Insumo</TableHead><TableHead>Local</TableHead><TableHead>Saldo</TableHead><TableHead>Movimentar</TableHead></TableRow></TableHeader><TableBody>{stock.data.items.map(item => <TableRow key={`${item.product_id}:${item.location_id}`}><TableCell><strong>{item.product_name}</strong><span className="block text-xs">{item.categoria || ""} {item.product_active ? "" : "· Arquivado"}</span></TableCell><TableCell>{item.location_code} · {item.location_name}{item.location_active ? "" : " · Inativo"}</TableCell><TableCell>{amount(item.quantity)} {item.unidade || ""}</TableCell><TableCell><div className="flex gap-2"><Button size="sm" variant="outline" disabled={!!pending || busy || !connected || !item.product_active || !item.location_active} onClick={() => { setSelected(item); setType("entrada"); setQuantity(""); setReason(""); }}>Entrada</Button><Button size="sm" variant="outline" disabled={!!pending || busy || !connected || !item.product_active || !item.location_active} onClick={() => { setSelected(item); setType("saida"); setQuantity(""); setReason(""); }}>Saída</Button></div></TableCell></TableRow>)}</TableBody></Table>}
      <div className="flex items-center gap-2"><Button variant="outline" size="sm" disabled={page <= 1 || stock.isFetching} onClick={() => setPage(v => v - 1)}>Anterior</Button><span className="text-sm">Página {page} de {pageCount}</span><Button variant="outline" size="sm" disabled={page >= pageCount || stock.isFetching} onClick={() => setPage(v => v + 1)}>Próxima</Button></div>
    </section>
    <section className="space-y-3 rounded-lg border p-4"><h2 className="text-lg font-bold">Movimentações</h2>
      {history.isPending ? <p role="status">Carregando histórico…</p> : history.isError ? <div role="alert"><p>Não foi possível consultar o histórico nesta área.</p><Button variant="outline" onClick={() => void history.refetch()}>Tentar novamente</Button></div> : !history.data?.items.length ? <p>Nenhuma movimentação encontrada.</p> : <Table><TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Insumo</TableHead><TableHead>Local</TableHead><TableHead>Tipo</TableHead><TableHead>Quantidade</TableHead><TableHead>Saldo anterior → atual</TableHead><TableHead>Motivo</TableHead><TableHead>Responsável</TableHead></TableRow></TableHeader><TableBody>{history.data.items.map(item => <TableRow key={item.id}><TableCell>{new Date(item.created_at).toLocaleString("pt-BR")}</TableCell><TableCell>{item.product_name}</TableCell><TableCell>{item.location_id}</TableCell><TableCell>{item.type === "entrada" ? "Entrada" : "Saída"}</TableCell><TableCell>{amount(item.quantity)}</TableCell><TableCell>{amount(item.before_quantity)} → {amount(item.after_quantity)}</TableCell><TableCell>{item.reason}</TableCell><TableCell>{item.actor_id}</TableCell></TableRow>)}</TableBody></Table>}
      <div className="flex items-center gap-2"><Button variant="outline" size="sm" disabled={historyPage <= 1 || history.isFetching} onClick={() => setHistoryPage(v => v - 1)}>Anterior</Button><span className="text-sm">Página {historyPage} de {historyCount}</span><Button variant="outline" size="sm" disabled={historyPage >= historyCount || history.isFetching} onClick={() => setHistoryPage(v => v + 1)}>Próxima</Button></div>
    </section>
    <Dialog open={!!selected} onOpenChange={open => { if (!open && !busy) setSelected(null); }}><DialogContent preventClose={busy}><DialogHeader><DialogTitle>{type === "entrada" ? "Entrada de estoque" : "Saída de estoque"}</DialogTitle></DialogHeader>{selected && <form className="space-y-4" onSubmit={submit}><p><strong>{selected.product_name}</strong> · {selected.location_code} · saldo {amount(selected.quantity)} {selected.unidade || ""}</p><label className="block text-sm">Quantidade<Input inputMode="decimal" value={quantity} onChange={event => setQuantity(event.target.value)} required /></label><label className="block text-sm">Motivo<textarea className={field} rows={3} minLength={3} maxLength={500} value={reason} onChange={event => setReason(event.target.value)} required /></label><DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setSelected(null)}>Cancelar</Button><Button type="submit" disabled={busy || !!pending || !connected}>Registrar {type}</Button></DialogFooter></form>}</DialogContent></Dialog>
  </main>;
}

export default function CoreStock({ area, pdv = false }: { area: StockArea; pdv?: boolean }) {
  const auth = useCoreAuth();
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }));
  if (auth.state.phase === "signed_out") return <Navigate to="/login" replace />;
  if (auth.state.phase === "challenge") return <Navigate to="/mfa" replace />;
  const tenantId = auth.state.context?.securityContext.tenantId, employeeId = auth.state.context?.profile.id, sessionScope = auth.state.cacheScope;
  if (typeof tenantId !== "string" || !UUID.test(tenantId) || typeof employeeId !== "string" || !UUID.test(employeeId) ||
      !sessionScope || !auth.state.expiresAt || Date.now() >= auth.state.expiresAt) return <main role="alert" className="p-6">Sessão ou contexto de empresa indisponível. Estoque bloqueado.</main>;
  return <QueryClientProvider client={client}><StockContent key={`${sessionScope}:${area}`} tenantId={tenantId} employeeId={employeeId} sessionScope={sessionScope} area={area} pdv={pdv} /></QueryClientProvider>;
}
