import { useEffect, useRef, useState, type FormEvent } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Link, Navigate } from "react-router-dom";
import { Paperclip } from "lucide-react";
import { OrderAttachmentList, type OrderAttachmentListItem } from "@/components/ordens/OrderAttachmentList";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sanitizeOrderAttachmentFileName } from "@/lib/orderAttachmentRules";
import { useCoreAuth } from "./CoreAuthProvider";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function Attachments({ tenantId, scope }: { tenantId: string; scope: string }) {
  const auth = useCoreAuth();
  const [input, setInput] = useState("");
  const [orderId, setOrderId] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const download = useRef<AbortController | null>(null);
  const urls = useRef<Set<string>>(new Set());
  useEffect(() => () => {
    download.current?.abort();
    for (const url of urls.current) URL.revokeObjectURL(url);
    urls.current.clear();
  }, [orderId, scope]);
  const attachments = useQuery({
    queryKey: ["core-order-attachments", scope, tenantId, orderId], enabled: Boolean(orderId), staleTime: 0, gcTime: 0, retry: false,
    queryFn: ({ signal }) => auth.listOrderAttachments(orderId, tenantId, signal),
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    const value = input.trim().toLowerCase();
    if (!UUID.test(value)) { setMessage("Informe o identificador válido do pedido."); return; }
    setMessage(null);
    if (value === orderId) void attachments.refetch(); else setOrderId(value);
  }
  async function open(attachment: OrderAttachmentListItem) {
    if (download.current) return;
    const controller = new AbortController();
    download.current = controller;
    setOpening(attachment.id);
    setMessage(null);
    try {
      const blob = await auth.readOrderAttachment(attachment.object_path, tenantId, controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      urls.current.add(url);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = sanitizeOrderAttachmentFileName(attachment.nome_arquivo);
      anchor.rel = "noreferrer";
      anchor.click();
      window.setTimeout(() => { URL.revokeObjectURL(url); urls.current.delete(url); }, 60_000);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : "Não foi possível baixar o anexo.");
    } finally {
      if (download.current === controller) download.current = null;
      if (!controller.signal.aborted) setOpening(null);
    }
  }
  return <main className="mx-auto max-w-4xl space-y-5 p-6 text-foreground">
    <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Anexos do pedido</h1><Button variant="outline" asChild><Link to="/pdv/clientes/busca">Busca de clientes</Link></Button></header>
    <p className="text-sm text-muted-foreground">Consulta somente leitura. Informe o identificador do pedido; cada anexo é verificado novamente ao baixar.</p>
    <form className="flex flex-wrap gap-2" onSubmit={submit}>
      <label className="min-w-0 flex-1"><span className="sr-only">Identificador do pedido</span><Input value={input} onChange={event => setInput(event.target.value)} placeholder="Identificador do pedido" skipUppercase autoComplete="off" /></label>
      <Button type="submit">Consultar</Button>
    </form>
    {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
    {orderId && <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><Paperclip className="h-4 w-4" />Anexos</CardTitle></CardHeader>
      <CardContent><OrderAttachmentList items={attachments.data} loading={attachments.isLoading || attachments.isFetching} error={attachments.error}
        onRetry={() => void attachments.refetch()} onOpen={item => void open(item)} openingAttachmentId={opening} readOnly /></CardContent></Card>}
  </main>;
}

export default function CoreOrderAttachments() {
  const auth = useCoreAuth();
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }));
  if (auth.state.phase === "signed_out") return <Navigate to="/login" replace />;
  if (auth.state.phase === "challenge") return <Navigate to="/mfa" replace />;
  const tenantId = auth.state.context?.securityContext.tenantId;
  const scope = auth.state.cacheScope;
  if (typeof tenantId !== "string" || !scope || !auth.state.expiresAt || Date.now() >= auth.state.expiresAt) return <main role="alert" className="p-6">Sessão ou empresa indisponível. Consulta bloqueada.</main>;
  return <QueryClientProvider client={client}><Attachments tenantId={tenantId.toLowerCase()} scope={scope} /></QueryClientProvider>;
}
