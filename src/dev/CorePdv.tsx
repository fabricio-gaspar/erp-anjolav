import { CoreDevBrand } from "./CoreDevBrand";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPath, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PdvCustomerSearchField } from "@/components/caixa/PdvCustomerSearchField";
import { PdvCustomerResultRows } from "@/components/caixa/PdvCustomerResultRows";
import { CorePdvError, pdvBrowserOnline, type PdvOrder, type PdvItem, type CatalogItem, type OpenCashRegister, type StoragePosition } from "@/lib/corePdvClient";
import type { CustomerSearchArea, CustomerSearchItem } from "@/lib/coreCustomerClient";
import { CorePdvPaymentFields, newPaymentDraft, parsePaymentDrafts, type PaymentDraft } from "./CorePdvPaymentFields";
import { CorePdvCartItem, newCartRow, type PdvCartRow } from "./CorePdvCartItem";
import { corePdvQueueChannel, enqueueCorePdv, listCorePdvQueue, removeConfirmedCorePdv, syncCorePdvQueue, type QueueEntry } from "@/lib/corePdvQueue";
import type { PdvSaleRequest } from "@/lib/pdvSale";
import { loadReceipt, saveReceipt, type PendingReceipt } from "@/lib/corePdvPendingReceipt";
import { getCanonicalPdvPath, getPdvFrontPath } from "@/lib/authorization";
import { useCoreAuth } from "./CoreAuthProvider";
import { coreCustomerDirectoryEnabled, coreFilesEnabled, corePdvFinancialReadsEnabled, corePdvPositionsEnabled, corePdvCapacityReadEnabled, coreProductionEnabled, coreStockEnabled } from "./coreDevMode";
import { CorePdvStorageSettings } from "./CorePdvStorageSettings";
import { CorePdvCapacity } from "./CorePdvCapacity";
import { CorePdvAttachmentPanel } from "./CorePdvAttachmentPanel";
import { CorePdvCreditRead, CorePdvPaymentsRead } from "./CorePdvFinancialReads";
import "@/styles/pdv-layout.css";
import "@/styles/pdv-cashier.css";

type Cursor = { createdAt: string; id: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const pendingKey = "anjolav-dev-pdv-reconcile";
const loadPending = () => { try { return sessionStorage.getItem(pendingKey) === "1"; } catch { return true; } };
const setPending = (v: boolean): boolean => { try { if (v) sessionStorage.setItem(pendingKey, "1"); else sessionStorage.removeItem(pendingKey); return true; } catch { return false; } };
const field = "block w-full rounded border bg-background p-2 text-sm";

function PdvContent({ tenantId, area }: { tenantId: string; area: CustomerSearchArea }) {
  const auth = useCoreAuth();
  const { search, hash } = useLocation();
  const navigate = useNavigate();
  const pdvPath = getCanonicalPdvPath(area);
  const moduleNavigation = { state: { pdvReturnTo: createPath({ pathname: `${pdvPath}/rol`, search, hash }) } };
  const scope = { tenantId, area };
  const domesticReceiptEnabled = area === "residencial" && import.meta.env.VITE_DEV_PDV_DOMESTIC_RECEIPT === "core";
  const [busy, setBusy] = useState(false);
  const [browserOnline, setBrowserOnline] = useState(pdvBrowserOnline);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [uncertain, setUncertain] = useState(loadPending);
  const [reconciled, setReconciled] = useState(false);
  const [pendingReceipt, setPendingReceipt] = useState<PendingReceipt | null>(() => domesticReceiptEnabled ? loadReceipt(auth.state.accountId, tenantId, area) : null);
  const [customerTerm, setCustomerTerm] = useState("");
  const customerTermRef = useRef("");
  const [customers, setCustomers] = useState<CustomerSearchItem[]>([]);
  const [customer, setCustomer] = useState<CustomerSearchItem | null>(null);
  const [productTerm, setProductTerm] = useState("");
  const [products, setProducts] = useState<CatalogItem[]>([]);
  const [moreProducts, setMoreProducts] = useState(false);
  const [cart, setCart] = useState<PdvCartRow[]>([]);
  const [deliveryDate, setDeliveryDate] = useState("");
  const [notes, setNotes] = useState("");
  const [cashId, setCashId] = useState("");
  const [cashRegisters, setCashRegisters] = useState<OpenCashRegister[]>([]);
  const [cashLoading, setCashLoading] = useState(true);
  const [cashError, setCashError] = useState("");
  const [cashRefresh, setCashRefresh] = useState(0);
  const [term, setTerm] = useState("");
  const [searchedTerm, setSearchedTerm] = useState("");
  const [orders, setOrders] = useState<PdvOrder[]>([]);
  const [next, setNext] = useState<Cursor | null>(null);
  const [selected, setSelected] = useState<PdvOrder | null>(null);
  const [items, setItems] = useState<PdvItem[]>([]);
  const [nextItem, setNextItem] = useState<string | null>(null);
  const [positions, setPositions] = useState<StoragePosition[]>([]);
  const [positionRefresh, setPositionRefresh] = useState(0);
  const [positionPage, setPositionPage] = useState(1);
  const [positionMore, setPositionMore] = useState(false);
  const [positionError, setPositionError] = useState("");
  const [occupancy, setOccupancy] = useState<Record<string, string>>({});
  const [occupancyError, setOccupancyError] = useState("");
  const [editingPosition, setEditingPosition] = useState<{ itemId: string; value: string } | null>(null);
  const [payments, setPayments] = useState<PaymentDraft[]>(() => [newPaymentDraft()]);
  const [moment, setMoment] = useState<"ENTRADA" | "RETIRADA">("RETIRADA");
  const queueEnabled = import.meta.env.VITE_DEV_PDV_OFFLINE === "core";
  const actorId = auth.state.accountId;
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [queueError, setQueueError] = useState("");
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueVersion, setQueueVersion] = useState(0);
  const [permitVersion, setPermitVersion] = useState(0);
  const [permit, setPermit] = useState<{ actorId: string; tenantId: string; area: CustomerSearchArea; until: number } | null>(null);
  const [acceptServerPricing, setAcceptServerPricing] = useState(false);
  const validOfflinePermit = Boolean(queueEnabled && actorId && permit && permit.actorId === actorId && permit.tenantId === tenantId && permit.area === area && Date.now() < permit.until);

  useEffect(() => {
    const update = () => setBrowserOnline(pdvBrowserOnline());
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    update();
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);

  useEffect(() => {
    if (!queueEnabled || !actorId || !browserOnline) return;
    let active = true;
    setPermit(null);
    void auth.pdv(client => client.offlineReady({ tenantId, area }, actorId)).then(() => {
      if (active) setPermit({ actorId, tenantId, area, until: Math.min(Date.now() + 5 * 60_000, auth.state.expiresAt || 0) });
    }).catch(() => { if (active) setPermit(null); });
    return () => { active = false; };
  }, [queueEnabled, actorId, tenantId, area, browserOnline, auth.state.cacheScope, permitVersion]);

  useEffect(() => {
    if (!queueEnabled || !actorId) return;
    let active = true;
    setQueue([]); setQueueError(""); setQueueLoading(true);
    void listCorePdvQueue({ actorId, tenantId, area }).then(
      entries => { if (active) setQueue(entries); },
      caught => { if (active) setQueueError(caught instanceof Error ? caught.message : "Fila indisponível."); },
    ).finally(() => { if (active) setQueueLoading(false); });
    return () => { active = false; };
  }, [queueEnabled, actorId, tenantId, area, auth.state.cacheScope, queueVersion]);

  useEffect(() => {
    if (!queueEnabled || typeof BroadcastChannel === "undefined") return;
    try {
      const channel = new BroadcastChannel(corePdvQueueChannel);
      channel.onmessage = () => setQueueVersion(value => value + 1);
      return () => channel.close();
    } catch { return; }
  }, [queueEnabled]);

  useEffect(() => {
    let active = true;
    setCashId(""); setCashRegisters([]); setCashError(""); setCashLoading(true);
    void auth.pdv(client => client.openCashRegisters({ tenantId, area })).then(
      result => { if (active) setCashRegisters(result); },
      caught => { if (active) setCashError(caught instanceof Error ? caught.message : "Caixas indisponíveis."); },
    ).finally(() => { if (active) setCashLoading(false); });
    return () => { active = false; };
    // A sessão é recriada quando cacheScope muda; auth.pdv muda em cada render.
  }, [tenantId, area, auth.state.cacheScope, cashRefresh]);

  useEffect(() => {
    if (!corePdvPositionsEnabled()) return;
    let active = true;
    setPositions([]); setPositionPage(1); setPositionMore(false); setPositionError("");
    void auth.pdv(client => client.storagePositions({ tenantId, area }, "list")).then(result => {
      if (active) { setPositions(result.items); setPositionMore(result.hasMore); }
    }).catch(caught => { if (active) setPositionError(caught instanceof Error ? caught.message : "Catálogo indisponível."); });
    return () => { active = false; };
  }, [tenantId, area, auth.state.cacheScope, positionRefresh]);

  useEffect(() => {
    let active = true;
    if (!corePdvPositionsEnabled()) return;
    const selectedPosition = positions.find(position => position.nome_exibicao.trim().toLocaleLowerCase("pt-BR") === editingPosition?.value.trim().toLocaleLowerCase("pt-BR"));
    setOccupancy({}); setOccupancyError("");
    if (selectedPosition) void auth.pdv(client => client.storageOccupancy({tenantId,area}, [selectedPosition.id])).then(result => {
      if (active && result.length === 1) setOccupancy({[selectedPosition.id]: result[0].total});
      else if (active) setOccupancyError("Ocupação indisponível.");
    }).catch(() => { if (active) setOccupancyError("Ocupação indisponível."); });
    return () => { active = false; };
  }, [tenantId, area, auth.state.cacheScope, positions, editingPosition?.value, editingPosition?.itemId]);

  async function run(action: () => Promise<void>, mutation = false) {
    if (lock.current || (mutation && uncertain)) return;
    if (mutation && !pdvBrowserOnline()) {
      setBrowserOnline(false); setError("Sem conexão: operações do PDV não são registradas nem enfileiradas offline."); return;
    }
    lock.current = true; setBusy(true); setError(""); setNotice("");
    if (mutation && !setPending(true)) {
      setUncertain(true); setError("Armazenamento de sessão indisponível; escritas bloqueadas."); lock.current = false; setBusy(false); return;
    }
    try { await action(); if (mutation) setPending(false); }
    catch (caught) {
      if (mutation && (!(caught instanceof CorePdvError) || caught.uncertain || caught.status === 409)) {
        setPending(true); setUncertain(true); setReconciled(false);
      } else if (mutation) setPending(false);
      setError(caught instanceof Error ? caught.message : "Operação indisponível.");
    } finally { lock.current = false; setBusy(false); }
  }
  async function searchOrders(cursor?: Cursor) {
    const q = cursor ? searchedTerm : term.trim();
    if (q.length < 2) throw new Error("Digite ao menos dois caracteres do ROL ou cliente.");
    const result = await auth.pdv(client => client.search(scope, q, cursor));
    setOrders(previous => cursor ? [...previous, ...result.items] : result.items);
    setNext(result.next); setSearchedTerm(q);
    if (!cursor) { setSelected(null); setItems([]); setNextItem(null); }
  }
  async function loadItems(order: PdvOrder, afterId?: string) {
    const result = await auth.pdv(client => client.items(scope, order.id, afterId));
    if (!afterId && order.id !== selected?.id) setPayments([newPaymentDraft()]);
    setEditingPosition(null); setSelected(order); setItems(previous => afterId ? [...previous, ...result.items] : result.items); setNextItem(result.next);
  }
  function buildSale(prefix: "sale" | "offline"): PdvSaleRequest {
    if (!customer || !cart.length || !deliveryDate || cart.some(row => !Number.isFinite(row.quantity) || row.quantity <= 0 || row.quantity > 999)) throw new CorePdvError("Selecione cliente, itens e previsão de entrega válidos.", 400, false);
    return {
        clientId: customer.id, cashRegisterId: null, deliveryDate, urgent: false, urgencyPercentage: 0,
        discountAmount: 0, items: cart.map(row => ({ produto_id: row.product.id, quantidade: row.quantity,
          ...(row.color.trim() ? { cor_item: row.color.trim() } : {}), ...(row.brand.trim() ? { marca_item: row.brand.trim() } : {}),
          ...(row.damage.trim() ? { avarias: row.damage.trim() } : {}), ...(row.position.trim() ? { posicao_prateleira: row.position.trim() } : {}),
          ...(row.notes.trim() ? { observacoes: row.notes.trim() } : {}) })),
        payment: null, idempotencyKey: `pdv:${prefix}:${crypto.randomUUID()}`, notes: notes.trim() || null,
    };
  }
  async function createOrder(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      const result = await auth.pdv(client => client.create(scope, buildSale("sale")));
      const order = result.order as { number?: unknown; id: string };
      setCart([]); setCustomer(null); setNotes("");
      setNotice(`ROL ${typeof order.number === "string" ? order.number : order.id} lançado. Consulte o ROL antes de receber.`);
    }, true);
  }
  async function queueOrder() {
    await run(async () => {
      if (uncertain || pdvBrowserOnline() || !queueEnabled || !actorId || !permit || permit.actorId !== actorId || permit.tenantId !== tenantId || permit.area !== area || Date.now() >= permit.until || queueLoading || queueError || !acceptServerPricing) {
        throw new Error("Fila offline indisponível; reconecte e valide novamente o acesso.");
      }
      await enqueueCorePdv({ actorId, tenantId, area }, buildSale("offline"));
      setCart([]); setCustomer(null); setNotes(""); setAcceptServerPricing(false); setQueueVersion(value => value + 1);
      setNotice("Atendimento salvo localmente como pendente. Ainda não é um ROL e não foi enviado ao servidor.");
    });
  }
  async function syncQueue() {
    await run(async () => {
      if (!queueEnabled || !actorId || !pdvBrowserOnline() || !permit || permit.actorId !== actorId || permit.tenantId !== tenantId || permit.area !== area || Date.now() >= permit.until) throw new Error("Reconecte e valide novamente o acesso à fila.");
      try {
        await auth.pdv(client => client.offlineReady(scope, actorId));
        await syncCorePdvQueue({ actorId, tenantId, area }, request => auth.pdv(client => client.offlineCreate(scope, actorId, request)));
        setNotice("Fila consultada no servidor. Confira os registros confirmados e aqueles que precisam de revisão.");
      } finally { setQueueVersion(value => value + 1); }
    });
  }
  async function removeConfirmed(id: string) {
    await run(async () => {
      if (!actorId) throw new Error("Sessão indisponível.");
      await removeConfirmedCorePdv({ actorId, tenantId, area }, id);
      setQueueVersion(value => value + 1);
    });
  }
  async function pay(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      if (!selected || cashLoading || cashError || !cashRegisters.some(register => register.id === cashId)) throw new CorePdvError("Selecione um caixa aberto disponível e um ROL.", 400, false);
      const payment = parsePaymentDrafts(payments);
      if (!domesticReceiptEnabled) {
        await auth.pdv(client => client.receive(scope, { orderId: selected.id, cashRegisterId: cashId, moment, payment, idempotencyKey: `pdv:receipt:${crypto.randomUUID()}` }));
        setPayments([newPaymentDraft()]); setOrders(previous => previous.filter(order => order.id !== selected.id));
        setSelected(null); setItems([]); setNotice("Pagamento registrado pela API. Pesquise novamente para conferir o saldo.");
        return;
      }
      if (!actorId) throw new CorePdvError("Sessão indisponível.", 401, false);
      const pending: PendingReceipt = { actorId, tenantId, area, request: { orderId: selected.id, cashRegisterId: cashId, moment, payment, idempotencyKey: `pdv:receipt:${crypto.randomUUID()}` } };
      if (!saveReceipt(pending)) throw new CorePdvError("Não foi possível preparar a recuperação do pagamento.", 400, false);
      setPendingReceipt(pending);
      try { await auth.pdv(client => client.receiveDomestic(scope, pending.request)); }
      catch (caught) {
        if (caught instanceof CorePdvError && !caught.uncertain && caught.status !== 409) { saveReceipt(null); setPendingReceipt(null); }
        throw caught;
      }
      if (!saveReceipt(null)) throw new Error("Pagamento confirmado, mas não foi possível limpar o registro local; confira antes de continuar.");
      setPendingReceipt(null);
      setPayments([newPaymentDraft()]); setOrders(previous => previous.filter(order => order.id !== selected.id));
      setSelected(null); setItems([]); setNotice("Pagamento registrado pela API. Pesquise novamente para conferir o saldo.");
    }, true);
  }

  async function retryReceipt() {
    if (lock.current || !domesticReceiptEnabled || !pendingReceipt || !actorId || pendingReceipt.actorId !== actorId ||
        pendingReceipt.tenantId !== tenantId || pendingReceipt.area !== area || !pdvBrowserOnline()) return;
    lock.current = true; setBusy(true); setError(""); setNotice("");
    try {
      await auth.pdv(client => client.receiveDomestic(scope, pendingReceipt.request));
      if (!saveReceipt(null) || !setPending(false)) throw new Error("Pagamento confirmado, mas não foi possível limpar o registro local; confira antes de continuar.");
      setPendingReceipt(null); setUncertain(false); setReconciled(false); setSelected(null); setItems([]); setOrders([]);
      setPayments([newPaymentDraft()]); setNotice("Pagamento confirmado. Pesquise o ROL novamente para conferir o saldo.");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Operação indisponível."); }
    finally { lock.current = false; setBusy(false); }
  }

  return <main className="pdv-app-shell mx-auto max-w-5xl space-y-5 p-5 text-foreground">
    <CoreDevBrand />
    <header className="space-y-3">
      <div><h1 className="text-2xl font-bold">PDV {area === "industrial" ? "Industrial" : "Doméstico"} — DEV</h1><p className="text-sm text-muted-foreground">Atendimento pela API própria, sujeito às permissões e à disponibilidade do ambiente.</p></div>
      <nav aria-label="Navegação do PDV" className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={() => navigate(getPdvFrontPath(area))}>Voltar ao painel</Button>
        {coreCustomerDirectoryEnabled() && <Button variant="outline" disabled={busy} onClick={() => navigate(`${pdvPath}/clientes`, moduleNavigation)}>Clientes</Button>}
        {coreProductionEnabled() && <Button variant="outline" disabled={busy} onClick={() => navigate(`${pdvPath}/producao`, moduleNavigation)}>Produção</Button>}
        {coreStockEnabled() && <Button variant="outline" disabled={busy} onClick={() => navigate(`${pdvPath}/estoque`, moduleNavigation)}>Estoque</Button>}
        <Button variant="outline" disabled={busy || auth.busy} onClick={() => void run(auth.logout)}>Sair</Button>
      </nav>
    </header>
    <label className="block max-w-xs text-sm font-medium">
      Operação
      <select className={field} value={area} disabled={busy}
        onChange={event => navigate(getCanonicalPdvPath(event.target.value === "industrial" ? "industrial" : "residencial"))}>
        <option value="residencial">Doméstico</option>
        <option value="industrial">Industrial</option>
      </select>
    </label>
    {!browserOnline && <p role="status" className="rounded border border-amber-600 p-3">Sem conexão detectada. Pagamentos e baixas estão bloqueados. Se a fila estiver autorizada, o atendimento pode ser salvo como pendente, sem criar um ROL.</p>}
    {error && <p role="alert" className="rounded border border-destructive p-3 text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded border p-3">{notice}</p>}
    {uncertain && <div role="alert" className="space-y-2 rounded border border-amber-600 p-3"><p>O resultado de uma escrita é incerto ou já foi registrado. Novas escritas estão bloqueadas. Consulte o ROL e o caixa por fonte confiável antes de continuar; não repita o lançamento automaticamente.</p>{pendingReceipt && <div><p>O reenvio usa os mesmos dados e a mesma chave; se o servidor ainda não tiver recebido, poderá concluir o pagamento.</p><Button type="button" variant="outline" disabled={busy || !browserOnline} onClick={() => void retryReceipt()}>Reenviar o mesmo pagamento</Button></div>}<label className="block"><input type="checkbox" checked={reconciled} onChange={event => setReconciled(event.target.checked)} /> Conferi o resultado do atendimento e do caixa.</label><Button variant="outline" disabled={!reconciled || busy || !browserOnline} onClick={() => { if (!pdvBrowserOnline()) { setBrowserOnline(false); return; } if (saveReceipt(null) && setPending(false)) { setPendingReceipt(null); setUncertain(false); setReconciled(false); } }}>Liberar após conferência</Button></div>}
    {corePdvPositionsEnabled() && <CorePdvStorageSettings tenantId={tenantId} area={area} onChanged={() => setPositionRefresh(value => value + 1)} />}
    <datalist id="pdv-position-suggestions">{positions.map(position => <option key={position.id} value={position.nome_exibicao} />)}</datalist>
    {positionError && <p role="status" className="text-sm">Sugestões de posição indisponíveis: {positionError}</p>}
    {positionMore && <Button type="button" variant="outline" disabled={busy} onClick={() => void run(async () => {
      const result = await auth.pdv(client => client.storagePositions(scope, "list", positionPage + 1));
      setPositions(previous => [...previous, ...result.items]); setPositionPage(previous => previous + 1); setPositionMore(result.hasMore);
    })}>Carregar mais sugestões de posição</Button>}
    <section className="space-y-3 rounded-lg border p-4"><h2 className="text-lg font-bold">Consultar ROL</h2><form className="flex gap-2" onSubmit={event => { event.preventDefault(); void run(() => searchOrders()); }}><Input aria-label="Número do ROL ou cliente" value={term} onChange={event => setTerm(event.target.value)} placeholder="Número do ROL ou nome do cliente" maxLength={120} /><Button disabled={busy}>Buscar</Button></form>
      <div className="space-y-2">{orders.map(order => <button type="button" className="block w-full rounded border p-3 text-left hover:bg-muted" key={order.id} disabled={busy} onClick={() => void run(() => loadItems(order))}><strong>{order.numero}</strong> · {order.cliente.nome_fantasia || order.cliente.razao_social} · {order.status} · total {order.valor_total} · pago {order.valor_pago}</button>)}</div>
      {next && <Button variant="outline" disabled={busy} onClick={() => void run(() => searchOrders(next))}>Mais ROLs</Button>}
      {selected && <div className="space-y-3 rounded border p-3"><h3 className="font-bold">ROL {selected.numero} — {selected.status} / {selected.status_pagamento}</h3><ul className="space-y-2">{items.map(item => <li key={item.id} className="rounded border p-2"><div>{item.produto?.nome || "Produto indisponível"} · quantidade {item.quantidade} · posição {item.posicao_prateleira || "não informada"}</div>{editingPosition?.itemId === item.id ? <div className="flex flex-wrap gap-2"><Input aria-label={`Posição de ${item.produto?.nome || "item"}`} list="pdv-position-suggestions" maxLength={100} value={editingPosition.value} onChange={event => setEditingPosition({ itemId:item.id, value:event.target.value })} /><span role="status" className="w-full text-xs text-muted-foreground">{occupancyError || (() => { const p = positions.find(position => position.nome_exibicao.trim().toLocaleLowerCase("pt-BR") === editingPosition.value.trim().toLocaleLowerCase("pt-BR")); return p && occupancy[p.id] !== undefined ? `${occupancy[p.id]} item(ns) visível(is) em ROL ativo nesta posição` : ""; })()}</span><Button type="button" disabled={busy || uncertain || !browserOnline} onClick={() => void run(async () => { await auth.pdv(client => client.position(scope, selected.id, item.id, editingPosition.value.trim() || null)); setEditingPosition(null); await loadItems(selected); setNotice("Posição registrada. Confira o ROL atualizado."); }, true)}>Salvar posição</Button><Button type="button" variant="outline" disabled={busy} onClick={() => setEditingPosition(null)}>Cancelar</Button></div> : <Button type="button" size="sm" variant="outline" disabled={busy || uncertain || !browserOnline || ["entregue","cancelada","cancelado"].includes(selected.status)} onClick={() => setEditingPosition({ itemId:item.id, value:item.posicao_prateleira || "" })}>Editar posição</Button>}</li>)}</ul>{nextItem && <Button variant="outline" disabled={busy} onClick={() => void run(() => loadItems(selected, nextItem))}>Mais itens</Button>}
        {coreFilesEnabled() && <CorePdvAttachmentPanel key={`${tenantId}:${selected.id}:${auth.state.cacheScope}`} tenantId={tenantId} orderId={selected.id} />}
        {corePdvFinancialReadsEnabled() && <CorePdvPaymentsRead key={`${tenantId}:${area}:${selected.id}:${auth.state.cacheScope}`} tenantId={tenantId} area={area} orderId={selected.id} />}
        <form onSubmit={event => void pay(event)} className="grid gap-2 sm:grid-cols-2"><h4 className="font-bold sm:col-span-2">Registrar pagamento manual</h4><div className="space-y-1"><label htmlFor="pdv-cash-register">Caixa aberto</label><select id="pdv-cash-register" className={field} value={cashId} disabled={busy || cashLoading || !!cashError || !cashRegisters.length} onChange={event => setCashId(event.target.value)} required><option value="">{cashLoading ? "Carregando caixas…" : "Selecione um caixa"}</option>{cashRegisters.map(register => <option key={register.id} value={register.id}>{register.identificador_caixa} — aberto em {new Date(register.data_abertura).toLocaleString("pt-BR")}</option>)}</select><Button type="button" size="sm" variant="outline" disabled={busy || cashLoading} onClick={() => { setCashId(""); setCashRegisters([]); setCashLoading(true); setCashRefresh(value => value + 1); }}>Atualizar caixas</Button><p aria-live="polite" className="text-sm text-muted-foreground">{cashError ? `Não foi possível consultar os caixas: ${cashError}` : !cashLoading && !cashRegisters.length ? "Nenhum caixa aberto acessível nesta empresa e operação." : "Caixas compartilhados pela empresa; selecione o caixa do atendimento."}</p></div><label>Momento<select className={field} value={moment} onChange={event => setMoment(event.target.value as typeof moment)}><option value="ENTRADA">Entrada</option><option value="RETIRADA">Retirada</option></select></label><CorePdvPaymentFields rows={payments} onChange={setPayments} disabled={busy || uncertain || !browserOnline} /><Button disabled={busy || uncertain || !browserOnline || cashLoading || !!cashError || !cashId}>Registrar pagamento</Button></form>
        <Button variant="outline" disabled={busy || uncertain || !browserOnline} onClick={() => { if (window.confirm(`Confirmar baixa do ROL ${selected.numero}?`)) void run(async () => { await auth.pdv(client => client.close(scope, selected.id)); setOrders(previous => previous.filter(order => order.id !== selected.id)); setSelected(null); setItems([]); setNotice("Baixa solicitada e confirmada pela API. Consulte o ROL para conferir."); }, true); }}>Dar baixa no ROL</Button></div>}
    </section>
    <section className="space-y-3 rounded-lg border p-4"><h2 className="text-lg font-bold">Novo lançamento</h2><p className="text-sm text-muted-foreground">Busca no catálogo autorizado; preços e totais são calculados pelo servidor. Lançamento no balcão sem pagamento inicial.</p><div className="pdv-customer-search"><div className="flex gap-2"><PdvCustomerSearchField value={customerTerm} onValueChange={value => { customerTermRef.current = value; setCustomerTerm(value); setCustomer(null); setCustomers([]); }} /><Button type="button" variant="outline" disabled={busy || !customerTerm.trim()} onClick={() => void run(async () => { const query = customerTerm.trim(); const result = await auth.search({ ...scope, term: query }); if (customerTermRef.current.trim() === query) setCustomers(result.items); })}>Buscar cliente</Button></div>{customers.length > 0 && <div className="pdv-customer-result-list"><PdvCustomerResultRows clients={customers} onSelect={id => { setCustomer(customers.find(c => c.id === id) || null); setCustomers([]); }} /></div>}</div>{customer && <p>Cliente selecionado: <strong>{customer.nome_fantasia || customer.razao_social}</strong></p>}
      {customer && corePdvFinancialReadsEnabled() && <CorePdvCreditRead key={`${tenantId}:${area}:${customer.id}:${auth.state.cacheScope}`} tenantId={tenantId} area={area} clientId={customer.id} />}
      <div className="flex gap-2"><Input disabled={busy} value={productTerm} onChange={event => { setProductTerm(event.target.value); setProducts([]); setMoreProducts(false); }} maxLength={80} placeholder="Produto ou serviço" /><Button type="button" variant="outline" disabled={busy || !productTerm.trim()} onClick={() => void run(async () => { const result = await auth.pdv(client => client.products(scope, productTerm.trim())); setProducts(result.items); setMoreProducts(result.hasMore); })}>Buscar item</Button></div><div className="space-y-1">{products.map(product => <button type="button" key={product.id} className="block w-full rounded border p-2 text-left hover:bg-muted" disabled={busy} onClick={() => { setCart(previous => previous.some(x => x.product.id === product.id) ? previous : [...previous, newCartRow(product)]); setProducts([]); }}>{product.nome} {product.codigo ? `· ${product.codigo}` : ""}</button>)}</div>{moreProducts && <p className="text-sm">Mais resultados disponíveis: refine a busca.</p>}
      <form className="space-y-3" onSubmit={event => void createOrder(event)}>{cart.map(row => <CorePdvCartItem key={row.product.id} row={row} disabled={busy || uncertain || (!browserOnline && !validOfflinePermit)} onChange={updated => setCart(previous => previous.map(item => item.product.id === row.product.id ? updated : item))} onRemove={() => setCart(previous => previous.filter(item => item.product.id !== row.product.id))} />)}<label className="block max-w-xs">Previsão de entrega<Input type="date" value={deliveryDate} onChange={event => setDeliveryDate(event.target.value)} required /></label>{corePdvCapacityReadEnabled() && deliveryDate && <CorePdvCapacity key={`${tenantId}:${area}:${deliveryDate}:${auth.state.cacheScope}`} tenantId={tenantId} area={area} deliveryDate={deliveryDate} />}<label className="block">Observações<Input value={notes} onChange={event => setNotes(event.target.value)} maxLength={500} /></label>{queueEnabled && !browserOnline && <label className="block text-sm"><input type="checkbox" checked={acceptServerPricing} onChange={event => setAcceptServerPricing(event.target.checked)} /> Entendo que o atendimento é apenas pendente e que preços e capacidade serão calculados pelo servidor na sincronização.</label>}<div className="flex flex-wrap gap-2"><Button disabled={busy || uncertain || !browserOnline || !customer || !cart.length || cart.some(x => !Number.isFinite(x.quantity) || x.quantity <= 0 || x.quantity > 999)}>Lançar ROL</Button>{queueEnabled && !browserOnline && <Button type="button" variant="outline" disabled={busy || uncertain || !actorId || queueLoading || !!queueError || !permit || permit.actorId !== actorId || permit.tenantId !== tenantId || permit.area !== area || Date.now() >= permit.until || !acceptServerPricing || !customer || !cart.length || !deliveryDate} onClick={() => void queueOrder()}>Salvar atendimento pendente</Button>}</div></form>
    </section>
    {queueEnabled && <section className="space-y-3 rounded-lg border p-4" aria-labelledby="queue-title">
      <h2 id="queue-title" className="text-lg font-bold">Fila de atendimentos</h2>
      <p className="text-sm text-muted-foreground">Atendimentos pendentes não são ROLs. A sincronização exige sessão e permissões válidas; o servidor aplica preços, capacidade e regras vigentes no momento do envio.</p>
      {queueLoading && <p>Carregando fila…</p>}
      {queueError && <p role="alert" className="text-destructive">{queueError}</p>}
      {!queueLoading && !queueError && !queue.length && <p>Nenhum atendimento nesta fila.</p>}
      <ul className="space-y-2">{queue.map(item => <li key={item.id} className="rounded border p-2 text-sm">
        {new Date(item.createdAt).toLocaleString("pt-BR")} — {item.state === "pending" ? "Pendente de envio" : item.state === "review" ? "Requer revisão" : `Confirmado: ROL ${item.orderNumber || item.orderId}${item.orderTotal === undefined ? "" : ` · ${new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(item.orderTotal)}`}${item.reconciled ? " · reconciliado" : ""}`}
        {item.message && <span> — {item.message}</span>}
        {item.state === "confirmed" && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void removeConfirmed(item.id)}>Remover registro local confirmado</Button>}
      </li>)}</ul>
      <Button type="button" variant="outline" disabled={busy || uncertain || !browserOnline || !actorId || queueLoading || !!queueError || !queue.some(item => item.state === "pending") || !permit || permit.actorId !== actorId || permit.tenantId !== tenantId || permit.area !== area || Date.now() >= permit.until} onClick={() => void syncQueue()}>Sincronizar até 5 pendentes</Button>
      <div className="flex flex-wrap gap-2"><Button type="button" variant="ghost" disabled={busy || queueLoading} onClick={() => setQueueVersion(value => value + 1)}>Atualizar fila</Button><Button type="button" variant="ghost" disabled={busy || !browserOnline} onClick={() => setPermitVersion(value => value + 1)}>Validar acesso à fila</Button></div>
      {!validOfflinePermit && <p className="text-sm text-muted-foreground">Fila indisponível até validar a sessão, as permissões e o servidor DEV.</p>}
    </section>}
  </main>;
}

export default function CorePdv({ area }: { area: CustomerSearchArea }) {
  const auth = useCoreAuth();
  if (auth.state.phase === "signed_out") return <Navigate to="/login" replace />;
  if (auth.state.phase === "challenge") return <Navigate to="/mfa" replace />;
  const tenantId = auth.state.context?.securityContext.tenantId;
  if (typeof tenantId !== "string" || !uuid.test(tenantId)) return <main role="alert">Empresa indisponível. PDV bloqueado.</main>;
  return <PdvContent key={`${auth.state.cacheScope}:${area}`} tenantId={tenantId} area={area} />;
}
