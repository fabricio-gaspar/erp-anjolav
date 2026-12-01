import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OrderAttachmentList, categoryLabels } from "@/components/ordens/OrderAttachmentList";
import { ORDER_ATTACHMENT_CATEGORIES, sanitizeOrderAttachmentFileName, validateOrderAttachmentFile, type OrderAttachmentCategory } from "@/lib/orderAttachmentRules";
import type { CoreAttachment } from "@/lib/coreOrderAttachmentsClient";
import { coreDbAttachmentsEnabled } from "./coreDevMode";
import { useCoreAuth } from "./CoreAuthProvider";

// Mounted only inside the independently authenticated DEV PDV; the original
// OrderRecordsPanel and its production authentication remain unchanged.
export function CorePdvAttachmentPanel({ tenantId, orderId }: { tenantId: string; orderId: string }) {
  const auth = useCoreAuth();
  const [items,setItems] = useState<CoreAttachment[]>();
  const [error,setError] = useState<string | null>(null);
  const [message,setMessage] = useState<string | null>(null);
  const [loading,setLoading] = useState(false);
  const [opening,setOpening] = useState<string | null>(null);
  const [file,setFile] = useState<File | null>(null);
  const [category,setCategory] = useState<OrderAttachmentCategory>("recebimento");
  const [description,setDescription] = useState("");
  const [uploading,setUploading] = useState(false);
  const [revision,setRevision] = useState(0);
  const requestId = useRef(crypto.randomUUID());
  const active = useRef<AbortController | null>(null);
  const urls = useRef(new Set<string>());
  const inputRef = useRef<HTMLInputElement>(null);
  // Avoid a dependency on auth function identity: the provider recreates it per render.
  const listRef = useRef(auth.listOrderAttachments); listRef.current = auth.listOrderAttachments;
  const reload = useCallback(() => setRevision(x => x + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    setItems(undefined); setError(null); setLoading(true);
    void listRef.current(orderId,tenantId,controller.signal).then(
      rows => { if (!controller.signal.aborted) setItems(rows); },
      caught => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "Consulta indisponível."); },
    ).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [orderId,tenantId,auth.state.cacheScope,revision]);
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
  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!file || active.current || !coreDbAttachmentsEnabled()) return;
    const controller=new AbortController(); active.current=controller; setUploading(true); setMessage(null);
    try {
      validateOrderAttachmentFile(file);
      await auth.uploadOrderAttachment({ tenantId, orderId, requestId:requestId.current, category, description, file },controller.signal);
      if (controller.signal.aborted) return;
      setFile(null); setDescription(""); if (inputRef.current) inputRef.current.value="";
      requestId.current=crypto.randomUUID(); setMessage("Anexo registrado."); reload();
    } catch (caught) {
      if (!controller.signal.aborted) setMessage(caught instanceof Error ? `${caught.message} É possível tentar novamente com os mesmos dados.` : "Registro indisponível.");
    } finally { if (active.current === controller) active.current=null; if (!controller.signal.aborted) setUploading(false); }
  }
  function changed() { requestId.current=crypto.randomUUID(); setMessage(null); }
  return <section className="space-y-3 rounded border p-3" aria-label="Anexos do pedido">
    <h4 className="font-bold">Anexos</h4>
    <OrderAttachmentList items={items} loading={loading} error={error} onRetry={reload} openingAttachmentId={opening}
      onOpen={item => { const selected=items?.find(row => row === item); if (selected) void open(selected); }} readOnly={!coreDbAttachmentsEnabled()} />
    {coreDbAttachmentsEnabled() && <form onSubmit={event => void upload(event)} className="grid gap-2">
      <label>Arquivo (JPG, PNG, WebP ou PDF, até 8 MB)<Input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={uploading} onChange={event => { changed(); setFile(event.target.files?.[0] ?? null); }} required /></label>
      <label>Categoria<select className="block w-full rounded border bg-background p-2" value={category} disabled={uploading} onChange={event => { changed(); setCategory(event.target.value as OrderAttachmentCategory); }}>
        {ORDER_ATTACHMENT_CATEGORIES.map(value => <option key={value} value={value}>{categoryLabels[value]}</option>)}</select></label>
      <label>Descrição opcional<Input value={description} maxLength={2000} disabled={uploading} onChange={event => { changed(); setDescription(event.target.value); }} /></label>
      <Button type="submit" disabled={uploading || Boolean(opening) || !file}>{uploading ? "Registrando…" : "Registrar anexo"}</Button>
    </form>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}
