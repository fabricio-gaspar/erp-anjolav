import { useEffect, useRef, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { getNextProductionStage, productionStageLabels, PRODUCTION_STAGE_SEQUENCE, type ProductionStage } from "@/lib/productionWorkflow";
import { CoreProductionError, productionOnline, type ProductionBatch, type ProductionHistory, type ProductionItem, type ProductionOrder } from "@/lib/coreProductionClient";
import type { CustomerSearchArea } from "@/lib/coreCustomerClient";
import { useCoreAuth } from "./CoreAuthProvider";
import { coreFilesEnabled } from "./coreDevMode";
import { CoreOrderRecordsReadOnly } from "./CoreOrderRecordsReadOnly";

const pendingKey = "anjolav-dev-production-reconcile";
function pendingRead(): string | null {
  try { return sessionStorage.getItem(pendingKey); }
  catch { return "Armazenamento de sessão indisponível; escritas bloqueadas."; }
}
function pendingSet(value: string | null): boolean {
  try { if (value === null) sessionStorage.removeItem(pendingKey); else sessionStorage.setItem(pendingKey, value); return true; }
  catch { return false; }
}
const field = "block w-full rounded border bg-background p-2 text-sm";
const label = (stage: string | null) => stage && Object.prototype.hasOwnProperty.call(productionStageLabels, stage) ? productionStageLabels[stage as ProductionStage] : stage || "—";

function ProductionWorkspace({ tenantId, area, onBusyChange }: { tenantId: string; area: CustomerSearchArea; onBusyChange: (value: boolean) => void }) {
  const auth = useCoreAuth();
  const scope = { tenantId, area };
  const [stage, setStage] = useState<ProductionStage | "all">("all");
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selected, setSelected] = useState<ProductionOrder | null>(null);
  const [items, setItems] = useState<ProductionItem[]>([]);
  const [nextItem, setNextItem] = useState<string | null>(null);
  const [history, setHistory] = useState<ProductionHistory[]>([]);
  const [nextHistory, setNextHistory] = useState<string | null>(null);
  const [batches, setBatches] = useState<ProductionBatch[]>([]);
  const [nextBatch, setNextBatch] = useState<string | null>(null);
  const [itemId, setItemId] = useState("");
  const [position, setPosition] = useState("");
  const [resource, setResource] = useState("");
  const [pending, setPending] = useState<string | null>(pendingRead);
  const [reconciled, setReconciled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const lock = useRef(false);
  const selectedOrders = orders.filter(order => selectedIds.includes(order.id));
  const sameStage = selectedOrders.length > 0 && selectedOrders.length === selectedIds.length && selectedOrders.every(order => order.status === selectedOrders[0].status);
  const current = sameStage ? selectedOrders[0].status : null;
  const nextStage = current ? getNextProductionStage(current) : null;
  const resourceRequired = nextStage === "lavagem" || nextStage === "secagem";

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setOrders([]); setNext(null); setSelectedIds([]);
    void auth.production(client => client.orders({ tenantId, area }, stage === "all" ? null : stage, null, controller.signal)).then(
      result => { if (!controller.signal.aborted) { setOrders(result.items); setNext(result.next); } },
      caught => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "Fila indisponível."); },
    ).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
    // Auth provider actions are recreated on render; session identity is cacheScope.
  }, [tenantId, area, stage, revision, auth.state.cacheScope]);

  async function read(action: () => Promise<void>) {
    if (lock.current || loading) return;
    lock.current = true; setBusy(true); onBusyChange(true); setError(""); setNotice("");
    try { await action(); } catch (caught) { setError(caught instanceof Error ? caught.message : "Consulta indisponível."); }
    finally { lock.current = false; setBusy(false); onBusyChange(false); }
  }
  async function write(description: string, action: () => Promise<void>) {
    if (lock.current || pending !== null || loading) return;
    if (!productionOnline()) { setError("Sem conexão: nenhuma operação foi enviada."); return; }
    if (!window.confirm(description)) return;
    lock.current = true; setBusy(true); onBusyChange(true); setError(""); setNotice("");
    const marker = "1";
    if (!pendingSet(marker)) { setPending("Armazenamento de sessão indisponível; escritas bloqueadas."); setError("Não foi possível preparar a conferência da operação."); lock.current = false; setBusy(false); onBusyChange(false); return; }
    try {
      await action();
      if (!pendingSet(null)) { setPending(marker); setError("Confirme o resultado antes de liberar novas operações."); }
      else { setPending(null); setNotice("Operação confirmada pela API. Atualize as consultas para conferir o resultado."); }
      setSelectedIds([]); setRevision(value => value + 1);
    } catch (caught) {
      const uncertain = !(caught instanceof CoreProductionError) || caught.uncertain;
      if (uncertain || !pendingSet(null)) { setPending(marker); setReconciled(false); }
      else setPending(null);
      setError(caught instanceof Error ? caught.message : "Operação indisponível.");
    } finally { lock.current = false; setBusy(false); onBusyChange(false); }
  }
  async function moreOrders() {
    if (!next) return;
    const result = await auth.production(client => client.orders(scope, stage === "all" ? null : stage, next));
    setOrders(previous => [...previous, ...result.items]); setNext(result.next);
  }
  async function showItems(order: ProductionOrder, afterId?: string | null) {
    const result = await auth.production(client => client.items(scope, order.id, afterId));
    setSelected(order); setItems(previous => afterId ? [...previous, ...result.items] : result.items); setNextItem(result.next);
    if (!afterId) { setHistory([]); setNextHistory(null); setItemId(""); setPosition(""); }
  }
  async function showHistory(order: ProductionOrder, afterId?: string | null) {
    const result = await auth.production(client => client.history(scope, order.id, afterId));
    setHistory(previous => afterId ? [...previous, ...result.items] : result.items); setNextHistory(result.next);
  }
  async function showBatches(afterId?: string | null) {
    const result = await auth.production(client => client.batches(scope, afterId));
    setBatches(previous => afterId ? [...previous, ...result.items] : result.items); setNextBatch(result.next);
    if (!afterId && result.items.length === 0) setNotice("Nenhum lote visível nesta área.");
  }
  const disabled = busy || loading;
  return <div className="space-y-4">
    {error && <p role="alert" className="rounded border border-destructive p-3 text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded border p-3">{notice}</p>}
    {pending !== null && <div role="alert" className="space-y-2 rounded border border-amber-600 p-3"><p>Uma operação pode ter sido aplicada. Novas escritas estão bloqueadas. Confira os ROLs e itens pela API ou fonte confiável antes de continuar.</p><label className="block text-sm"><input type="checkbox" checked={reconciled} onChange={event => setReconciled(event.target.checked)} /> Conferi o resultado da operação.</label><Button variant="outline" disabled={!reconciled || disabled} onClick={() => { if (pendingSet(null)) { setPending(null); setReconciled(false); } }}>Liberar após conferência</Button></div>}
    <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-3"><h2 className="text-lg font-semibold">Fila de produção</h2><label className="text-sm">Etapa<select className={field} value={stage} disabled={busy} onChange={event => { setStage(event.target.value as ProductionStage | "all"); setSelected(null); setItems([]); setHistory([]); }}><option value="all">Todas as etapas</option>{PRODUCTION_STAGE_SEQUENCE.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label><Button variant="outline" disabled={disabled} onClick={() => { setSelected(null); setItems([]); setHistory([]); setRevision(value => value + 1); }}>Atualizar fila</Button></div>
      <p className="text-sm text-muted-foreground">Selecione até 30 ROLs da mesma etapa para avançar. A lista é paginada por identificador.</p>
      {loading ? <p>Carregando fila…</p> : orders.length === 0 && !error ? <p>Nenhum ROL visível nesta etapa.</p> : <div className="divide-y">{orders.map(order => <div key={order.id} className="flex flex-wrap items-center gap-3 py-3"><Checkbox aria-label={`Selecionar ${order.numero}`} disabled={disabled || (!selectedIds.includes(order.id) && selectedIds.length >= 30)} checked={selectedIds.includes(order.id)} onCheckedChange={checked => setSelectedIds(previous => checked === true ? [...new Set([...previous, order.id])] : previous.filter(id => id !== order.id))} /><div className="min-w-0 flex-1"><strong>{order.numero}</strong> · {order.nome_fantasia || order.razao_social}<p className="text-sm text-muted-foreground">Prazo: {order.data_previsao_entrega || "não informado"}</p></div><Badge variant="outline">{label(order.status)}</Badge><Button variant="outline" disabled={disabled} onClick={() => void read(() => showItems(order))}>Itens e posição</Button></div>)}</div>}
      {next && <Button variant="outline" disabled={disabled} onClick={() => void read(moreOrders)}>Mais ROLs</Button>}
      <div className="space-y-2 rounded border p-3"><p>{selectedIds.length} selecionado(s){current ? ` · ${label(current)} → ${label(nextStage)}` : " · selecione ROLs da mesma etapa"}</p>{resourceRequired && <label className="block max-w-sm text-sm">Máquina ou recurso<Input maxLength={120} value={resource} onChange={event => setResource(event.target.value)} /></label>}<Button disabled={disabled || pending !== null || !sameStage || !current || !nextStage || (resourceRequired && !resource.trim())} onClick={() => { if (!current || !nextStage) return; const ids = [...selectedIds]; void write(`Avançar ${ids.length} ROL(s) de ${label(current)} para ${label(nextStage)}?`, async () => { await auth.production(client => client.advance(scope, { orderIds: ids, expectedStage: current, nextStage, resource: resource.trim() || null, idempotencyKey: `production:${crypto.randomUUID()}` })); setResource(""); setSelected(null); setItems([]); setHistory([]); }); }}>Avançar etapa</Button></div>
    </section>
    {selected && <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm"><h2 className="text-lg font-semibold">ROL {selected.numero} · itens</h2><p className="text-sm text-muted-foreground">A API ainda informa o identificador do produto, sem nome. Posição e qualidade são controles independentes.</p>{items.length === 0 && <p>Nenhum item visível.</p>}{items.map(item => <div key={item.id} className="rounded border p-3 text-sm"><p>Produto: <span className="break-all">{item.produto_id}</span> · quantidade {item.quantidade}</p><p>Posição: {item.posicao_prateleira || "não informada"} · retida: {item.quantidade_retida ?? "—"} · retrabalho: {item.quantidade_retrabalho ?? "—"}</p><Button size="sm" variant="outline" disabled={disabled} onClick={() => { setItemId(item.id); setPosition(item.posicao_prateleira || ""); }}>Editar posição</Button></div>)}{nextItem && <Button variant="outline" disabled={disabled} onClick={() => void read(() => showItems(selected, nextItem))}>Mais itens</Button>}
      {itemId && <div className="flex flex-wrap items-end gap-2"><label className="block text-sm">Nova posição (vazio para limpar)<Input maxLength={100} value={position} onChange={event => setPosition(event.target.value)} /></label><Button disabled={disabled || pending !== null} onClick={() => { const nextPosition = position.trim() || null; void write(`Atualizar posição do item ${itemId} do ROL ${selected.numero}?`, async () => { await auth.production(client => client.position(scope, { orderId: selected.id, itemId, position: nextPosition })); setItemId(""); setItems([]); setSelected(null); }); }}>Salvar posição</Button></div>}
      {coreFilesEnabled() && <CoreOrderRecordsReadOnly orderId={selected.id} />}
      <div className="space-y-2 border-t pt-3"><h3 className="font-semibold">Histórico de etapas</h3><Button variant="outline" disabled={disabled} onClick={() => void read(() => showHistory(selected))}>Consultar histórico</Button>{history.map(entry => <p className="text-sm" key={entry.id}>{label(entry.etapa_anterior)} → {label(entry.etapa_nova)} · {entry.created_at}</p>)}{nextHistory && <Button variant="outline" disabled={disabled} onClick={() => void read(() => showHistory(selected, nextHistory))}>Mais etapas</Button>}</div>
    </section>}
    <section className="space-y-2 rounded-2xl border bg-card p-4 shadow-sm"><h2 className="text-lg font-semibold">Lotes</h2><p className="text-sm text-muted-foreground">Lotes com pelo menos um ROL visível nesta área; a composição completa pode incluir outras áreas.</p><Button variant="outline" disabled={disabled} onClick={() => void read(() => showBatches())}>Consultar lotes</Button>{batches.map(batch => <p className="text-sm" key={batch.id}><strong>{batch.numero_lote}</strong> · {label(batch.etapa_atual)} · {batch.status}</p>)}{nextBatch && <Button variant="outline" disabled={disabled} onClick={() => void read(() => showBatches(nextBatch))}>Mais lotes</Button>}</section>
  </div>;
}

export default function CoreProduction() {
  const auth = useCoreAuth();
  const [area, setArea] = useState<CustomerSearchArea>("residencial");
  const [scopeLocked, setScopeLocked] = useState(false);
  if (auth.state.phase === "signed_out") return <Navigate to="/login" replace />;
  if (auth.state.phase === "challenge") return <Navigate to="/mfa" replace />;
  const tenantId = auth.state.context?.securityContext.tenantId;
  if (typeof tenantId !== "string") return <main role="alert" className="p-6">Empresa da sessão indisponível.</main>;
  return <main className="mx-auto max-w-5xl space-y-4 p-5 text-foreground"><header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">Produção — DEV</h1><p className="text-sm text-muted-foreground">Fila e posições pela API própria.</p></div><Button asChild variant="outline"><Link to="/dev/inicio">Início</Link></Button></header><label className="block max-w-xs text-sm">Área<select className={field} value={area} disabled={scopeLocked} onChange={event => setArea(event.target.value as CustomerSearchArea)}><option value="residencial">Doméstico</option><option value="industrial">Industrial</option></select></label><ProductionWorkspace key={`${auth.state.cacheScope}:${tenantId}:${area}`} tenantId={tenantId} area={area} onBusyChange={setScopeLocked} /></main>;
}
