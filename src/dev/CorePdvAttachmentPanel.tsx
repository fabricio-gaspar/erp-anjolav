import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OrderAttachmentList, categoryLabels } from "@/components/ordens/OrderAttachmentList";
import { ORDER_ATTACHMENT_CATEGORIES, sanitizeOrderAttachmentFileName, validateOrderAttachmentFile, type OrderAttachmentCategory } from "@/lib/orderAttachmentRules";
import type { CoreAttachment } from "@/lib/coreOrderAttachmentsClient";
import { coreDbAttachmentsEnabled } from "./coreDevMode";
import { useCoreAuth } from "./CoreAuthProvider";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// DEV-only: no token, filename or file content is stored in localStorage.
export function CorePdvAttachmentPanel({ tenantId, orderId, readOnly = false }: { tenantId: string; orderId: string; readOnly?: boolean }) {
  const auth = useCoreAuth();
  const canWrite = !readOnly && coreDbAttachmentsEnabled();
  const profile = auth.state.context?.profile.id;
  const storageKey = typeof profile === "string" && UUID.test(profile) && UUID.test(tenantId) && UUID.test(orderId)
    ? `anjolav:dev:attachment:${profile}:${tenantId}:${orderId}` : null;
  const [items,setItems] = useState<CoreAttachment[]>();
  const [error,setError] = useState<string | null>(null);
  const [message,setMessage] = useState<string | null>(null);
  const [loading,setLoading] = useState(false);
  const [opening,setOpening] = useState<string | null>(null);
  const [file,setFile] = useState<File | null>(null);
  const [category,setCategory] = useState<OrderAttachmentCategory>("recebimento");
  const [description,setDescription] = useState("");
  const [uploading,setUploading] = useState(false);
  const [ready,setReady] = useState(false);
  const [pending,setPending] = useState<string | null>(null);
  const [revision,setRevision] = useState(0);
  const active = useRef<AbortController | null>(null);
  const urls = useRef(new Set<string>());
  const inputRef = useRef<HTMLInputElement>(null);
  const authRef = useRef(auth); authRef.current = auth;
  const reload = useCallback(() => setRevision(x => x + 1), []);
  function localPending(): string | null {
    if (!storageKey || !navigator.locks) throw new Error("Recuperação segura de envio indisponível neste navegador.");
    const saved=localStorage.getItem(storageKey);
    if (saved !== null && !UUID.test(saved)) throw new Error("Registro local de envio inválido; gravação bloqueada.");
    return saved;
  }
  function savePending(id: string) {
    if (!storageKey) throw new Error("Identidade de envio indisponível.");
    localStorage.setItem(storageKey,id);
    if (localStorage.getItem(storageKey)!==id) throw new Error("Não foi possível preservar a referência do envio.");
  }
  function clearPending(id: string) {
    if (!storageKey) throw new Error("Identidade de envio indisponível.");
    const saved=localStorage.getItem(storageKey);
    if (saved && saved!==id) throw new Error("Outro envio aguarda resolução.");
    if (saved===id) localStorage.removeItem(storageKey);
    if (localStorage.getItem(storageKey)!==null) throw new Error("Não foi possível concluir a recuperação local.");
  }
  async function exclusive<T>(action: () => Promise<T>): Promise<T> {
    if (!storageKey || !navigator.locks) throw new Error("Recuperação segura de envio indisponível neste navegador.");
    return navigator.locks.request(storageKey,{ mode:"exclusive", ifAvailable:true }, async lock => {
      if (!lock) throw new Error("Outro envio ou verificação está em andamento neste navegador.");
      return action();
    });
  }
  async function syncPending(signal?: AbortSignal) {
    const saved=localPending();
    const remote=await authRef.current.pendingOrderAttachment(tenantId,orderId,signal);
    if (signal?.aborted) throw new DOMException("Operação cancelada.", "AbortError");
    const unresolved=saved ?? remote;
    if (!saved && remote) savePending(remote);
    if (!signal?.aborted) { setPending(unresolved); setReady(true); }
    return unresolved;
  }
  useEffect(() => {
    const controller = new AbortController();
    setItems(undefined); setError(null); setLoading(true);
    void authRef.current.listOrderAttachments(orderId,tenantId,controller.signal).then(
      rows => { if (!controller.signal.aborted) setItems(rows); },
      caught => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "Consulta indisponível."); },
    ).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [orderId,tenantId,auth.state.cacheScope,revision]);
  useEffect(() => {
    if (!canWrite) return;
    const controller=new AbortController(); setReady(false);
    void exclusive(() => syncPending(controller.signal)).catch(caught => {
      if (!controller.signal.aborted) { setReady(false); setMessage(caught instanceof Error ? caught.message : "Recuperação indisponível."); }
    });
    const onStorage = (event: StorageEvent) => {
      if (event.key !== storageKey || controller.signal.aborted) return;
      setReady(false);
      void exclusive(() => syncPending(controller.signal)).catch(() => { if (!controller.signal.aborted) setReady(false); });
    };
    window.addEventListener("storage",onStorage);
    return () => { controller.abort(); window.removeEventListener("storage",onStorage); };
  }, [orderId,tenantId,auth.state.cacheScope,storageKey,canWrite]);
  useEffect(() => () => {
    active.current?.abort();
    for (const url of urls.current) URL.revokeObjectURL(url);
    urls.current.clear();
  }, []);
  async function open(item: CoreAttachment) {
    if (active.current) return;
    const controller = new AbortController(); active.current = controller; setOpening(item.id); setMessage(null);
    try {
      const blob = await auth.readOrderAttachment(item,tenantId,controller.signal);
      if (controller.signal.aborted) return;
      const url=URL.createObjectURL(blob); urls.current.add(url);
      const anchor=document.createElement("a"); anchor.href=url; anchor.download=sanitizeOrderAttachmentFileName(item.nome_arquivo);
      anchor.rel="noreferrer"; anchor.click();
      window.setTimeout(() => { URL.revokeObjectURL(url); urls.current.delete(url); },60000);
    } catch (caught) { if (!controller.signal.aborted) setMessage(caught instanceof Error ? caught.message : "Download indisponível."); }
    finally { if (active.current === controller) active.current=null; if (!controller.signal.aborted) setOpening(null); }
  }
  async function resolvePending() {
    if (active.current) return;
    const controller=new AbortController(); active.current=controller; setUploading(true); setMessage(null);
    try {
      await exclusive(async () => {
        const saved=localPending();
        const remote=await authRef.current.pendingOrderAttachment(tenantId,orderId,controller.signal);
        const requestId=saved ?? remote;
        if (!requestId) { setPending(null); setReady(true); return; }
        if (!saved) savePending(requestId);
        const outcome=await authRef.current.resolveOrderAttachment(tenantId,orderId,requestId,controller.signal);
        if (controller.signal.aborted) return;
        clearPending(requestId);
        const next=await syncPending(controller.signal);
        setMessage(next ? "Outro envio aguarda resolução." : outcome === "committed" ? "O anexo foi registrado." : "O envio anterior foi cancelado com segurança.");
        reload();
      });
    } catch (caught) { if (!controller.signal.aborted) { setReady(false); setMessage(caught instanceof Error ? caught.message : "Não foi possível resolver o envio."); } }
    finally { if (active.current === controller) active.current=null; if (!controller.signal.aborted) setUploading(false); }
  }
  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!file || active.current || !canWrite || !ready || pending) return;
    const controller=new AbortController(); active.current=controller; setUploading(true); setMessage(null);
    try {
      validateOrderAttachmentFile(file);
      await exclusive(async () => {
        const saved=localPending();
        const remote=await authRef.current.pendingOrderAttachment(tenantId,orderId,controller.signal);
        if (saved || remote) {
          const outstanding=saved ?? remote!; if (!saved) savePending(outstanding);
          setPending(outstanding); throw new Error("Resolva o envio anterior antes de iniciar outro.");
        }
        const requestId=crypto.randomUUID(); savePending(requestId); setPending(requestId);
        await authRef.current.reserveOrderAttachment(tenantId,orderId,requestId,controller.signal);
        await authRef.current.uploadOrderAttachment({ tenantId, orderId, requestId, category, description, file },controller.signal);
        const outcome=await authRef.current.resolveOrderAttachment(tenantId,orderId,requestId,controller.signal);
        if (outcome!=="committed") throw new Error("O registro não foi confirmado.");
        if (controller.signal.aborted) return;
        clearPending(requestId);
        const next=await syncPending(controller.signal);
        if (next) throw new Error("Outro envio aguarda resolução.");
        setFile(null); setDescription(""); if (inputRef.current) inputRef.current.value="";
        setMessage("Anexo registrado."); reload();
      });
    } catch (caught) {
      if (!controller.signal.aborted) { setReady(false); setMessage(caught instanceof Error ? `${caught.message} Verifique o envio antes de alterar os dados.` : "Envio incerto."); }
    } finally { if (active.current === controller) active.current=null; if (!controller.signal.aborted) setUploading(false); }
  }
  const locked=uploading || !ready || Boolean(pending);
  return <section className="space-y-3 rounded border p-3" aria-label="Anexos do pedido">
    <h4 className="font-bold">Anexos</h4>
    <OrderAttachmentList items={items} loading={loading} error={error} onRetry={reload} openingAttachmentId={opening}
      onOpen={item => { const selected=items?.find(row => row === item); if (selected) void open(selected); }} readOnly={!canWrite} />
    {canWrite && <>
      {(!ready || pending) && <div role="alert" className="space-y-2 rounded border p-2 text-sm"><p>Verifique o envio pendente antes de alterar os dados ou iniciar outro.</p>
        <Button type="button" variant="outline" disabled={uploading || Boolean(opening)} onClick={() => void resolvePending()}>Verificar envio anterior</Button></div>}
      <form onSubmit={event => void upload(event)} className="grid gap-2">
        <label>Arquivo (JPG, PNG, WebP ou PDF, até 8 MB)<Input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={locked} onChange={event => setFile(event.target.files?.[0] ?? null)} required /></label>
        <label>Categoria<select className="block w-full rounded border bg-background p-2" value={category} disabled={locked} onChange={event => setCategory(event.target.value as OrderAttachmentCategory)}>
          {ORDER_ATTACHMENT_CATEGORIES.map(value => <option key={value} value={value}>{categoryLabels[value]}</option>)}</select></label>
        <label>Descrição opcional<Input value={description} maxLength={2000} disabled={locked} onChange={event => setDescription(event.target.value)} /></label>
        <Button type="submit" disabled={locked || Boolean(opening) || !file}>{uploading ? "Aguarde…" : "Registrar anexo"}</Button>
      </form>
    </>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}
