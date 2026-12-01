import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AlertTriangle, Eye, FileImage, FileText, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { OrderAttachmentCategory } from "@/lib/orderAttachmentRules";

export type OrderAttachmentListItem = {
  id: string; ordem_servico_id: string; categoria: OrderAttachmentCategory; nome_arquivo: string;
  descricao: string | null; object_path: string; content_type: string; size_bytes: number; created_at: string;
};
export const categoryLabels: Record<OrderAttachmentCategory, string> = {
  recebimento: "Recebimento", avaria: "Avaria", qualidade: "Qualidade", documento: "Documento", outro: "Outro",
};
function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}
export function OrderAttachmentList({ items, loading, error, onRetry, onOpen, openingAttachmentId, readOnly = false }: {
  items?: OrderAttachmentListItem[]; loading: boolean; error: unknown; onRetry: () => void;
  onOpen: (attachment: OrderAttachmentListItem) => void; openingAttachmentId: string | null; readOnly?: boolean;
}) {
  return (<>
          {loading ? (
            <div className="flex min-h-24 items-center justify-center" role="status">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
              <span className="ml-2 text-sm text-muted-foreground">Carregando anexos...</span>
            </div>
          ) : error ? (
            <div className="rounded-lg border border-destructive/25 bg-destructive/5 p-4" role="alert">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 text-destructive" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-destructive">Não foi possível consultar os anexos</p>
                  <p className="text-xs text-muted-foreground">Nenhum erro foi tratado como lista vazia.</p>
                </div>
              </div>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => onRetry()}>
                Tentar novamente
              </Button>
            </div>
          ) : items?.length === 0 ? (
            <div className="rounded-lg border border-dashed bg-muted/10 px-4 py-8 text-center">
              <FileImage className="mx-auto h-6 w-6 text-muted-foreground" />
              <p className="mt-2 text-sm font-medium">{readOnly ? "Nenhum anexo disponível" : "Nenhum anexo registrado"}</p>
              <p className="mt-1 text-xs text-muted-foreground">{readOnly ? "Nenhum anexo disponível para este pedido." : "Adicione somente evidências úteis para o atendimento e a operação."}</p>
            </div>
          ) : (
            <div className="grid gap-2 md:grid-cols-2">
              {items?.map((attachment) => {
                const AttachmentIcon = attachment.content_type === "application/pdf" ? FileText : FileImage;
                return (
                  <div key={attachment.id} className="flex min-w-0 items-center gap-3 rounded-lg border p-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                      <AttachmentIcon className="h-5 w-5 text-primary" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-medium">{attachment.nome_arquivo}</p>
                        <Badge variant="secondary" className="text-[10px]">
                          {categoryLabels[attachment.categoria]}
                        </Badge>
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {formatFileSize(attachment.size_bytes)} · {format(new Date(attachment.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                      </p>
                      {attachment.descricao && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{attachment.descricao}</p>}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-11 w-11 shrink-0"
                      onClick={() => onOpen(attachment)}
                      disabled={openingAttachmentId === attachment.id}
                      aria-label={`Abrir anexo ${attachment.nome_arquivo}`}
                    >
                      {openingAttachmentId === attachment.id
                        ? <Loader2 className="h-4 w-4 animate-spin" />
                        : <Eye className="h-4 w-4" />}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
  </>);
}
