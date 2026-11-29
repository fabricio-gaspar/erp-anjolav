import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Check, Clock3, MapPin, MessageCircle, PackageCheck, Pencil, Search, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useItensDisponibilizacaoDia, type DisponibilizacaoFilter, type ItemDisponibilizacaoDia } from "@/hooks/useHistoricoProducao";
import { usePdvStorageOccupancy, usePdvStoragePositions } from "@/hooks/usePdvStoragePositions";
import { pdvPositionKey } from "@/lib/pdvPositionKey";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { supabase } from "@/integrations/supabase/client";
import { formatarQuantidades, unidadeDoItem } from "@/lib/listaDiaRols";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { readyOrdersById } from "@/lib/rolAvailability";

interface DisponibilizacaoDoDiaModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEnviarDisponibilidade: (ordemId: string, modalidade: string, ordemNumero?: string) => Promise<boolean>;
  onOpenOrder?: (number: string) => void;
}

interface PosicaoRolResult {
  orderId: string;
  allItemsPositioned: boolean;
  readyForCustomer: boolean;
  deliveryQueueUpdated: boolean;
}

function formatDate(value: string | null) {
  if (!value) return "Sem prazo";
  return format(parseISO(value), "dd/MM/yyyy", { locale: ptBR });
}

const searchKey = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

export function DisponibilizacaoDoDiaModal({ open, onOpenChange, onEnviarDisponibilidade, onOpenOrder }: DisponibilizacaoDoDiaModalProps) {
  const today = format(new Date(), "yyyy-MM-dd");
  const [dateFrom, setDateFrom] = useState(today);
  const [dateTo, setDateTo] = useState(today);
  const [appliedPeriod, setAppliedPeriod] = useState({ from: today, to: today });
  const [filter, setFilter] = useState<DisponibilizacaoFilter>("todos");
  const [search, setSearch] = useState("");
  const [editingPosition, setEditingPosition] = useState<{ itemId: string; value: string } | null>(null);
  const [savingItemId, setSavingItemId] = useState<string | null>(null);
  const [sendingOrderId, setSendingOrderId] = useState<string | null>(null);
  const { activeArea } = useWorkspace();
  const positionArea = activeArea === "industrial" ? "industrial" : "residencial";
  const { data: storagePositions = [] } = usePdvStoragePositions(positionArea, open && Boolean(editingPosition));
  const { data: storageOccupancy = {}, isError: occupancyError, isLoading: occupancyLoading } = usePdvStorageOccupancy(positionArea, open && Boolean(editingPosition));
  const matchedStoragePosition = editingPosition && storagePositions.find((position) =>
    pdvPositionKey(position.nome_exibicao) === pdvPositionKey(editingPosition.value));
  const occupiedAtPosition = matchedStoragePosition ? storageOccupancy[matchedStoragePosition.id] ?? 0 : null;
  const queryClient = useQueryClient();
  const invalidRange = Boolean(dateFrom && dateTo && dateFrom > dateTo);
  const periodPending = dateFrom !== appliedPeriod.from || dateTo !== appliedPeriod.to;
  const { data: allItems = [], isLoading, isFetching, isError, refetch } = useItensDisponibilizacaoDia(
    open,
    appliedPeriod.from,
    appliedPeriod.to,
    "todos",
  );
  const applyPeriod = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const from = String(data.get("from") ?? "");
    const to = String(data.get("to") ?? "");
    setDateFrom(from);
    setDateTo(to);
    if (!from || !to || from > to) return;
    if (from === appliedPeriod.from && to === appliedPeriod.to) {
      void refetch();
      return;
    }
    setAppliedPeriod({ from, to });
  };
  const readiness = useMemo(() => readyOrdersById(allItems), [allItems]);
  const items = useMemo(() => {
    const term = searchKey(search);
    return allItems.filter((item) =>
      (filter === "todos" || item.disponivel === (filter === "disponiveis")) &&
      (!term || searchKey(item.numeroRol).includes(term) || searchKey(item.clienteNome).includes(term)),
    );
  }, [allItems, filter, search]);

  const grouped = useMemo(() => {
    const groups = new Map<string, { orderId: string; orderNumber: string; clientName: string; date: string | null; mode: string; items: ItemDisponibilizacaoDia[] }>();
    items.forEach((item) => {
      const current = groups.get(item.ordemId);
      if (current) current.items.push(item);
      else groups.set(item.ordemId, {
        orderId: item.ordemId,
        orderNumber: item.numeroRol,
        clientName: item.clienteNome,
        date: item.dataPrevisaoEntrega,
        mode: item.entregaModalidade,
        items: [item],
      });
    });
    return [...groups.values()];
  }, [items]);

  const quantities: Record<string, number> = {};
  for (const item of items) {
    const unit = unidadeDoItem(item.unidade);
    quantities[unit] = (quantities[unit] ?? 0) + Number(item.quantidade);
  }

  const savePosition = async () => {
    if (!editingPosition || savingItemId) return;
    setSavingItemId(editingPosition.itemId);
    try {
      const { data, error } = await supabase.rpc("registrar_posicao_item_rol", {
        _item_id: editingPosition.itemId,
        _posicao_prateleira: editingPosition.value.trim() || null,
      });
      if (error) throw error;

      const result = data as unknown as PosicaoRolResult;
      if (!result?.orderId) throw new Error("O sistema não confirmou a posição deste item.");

      setEditingPosition(null);
      void queryClient.invalidateQueries({ queryKey: ["pdv-storage-occupancy"] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["itens-disponibilizacao-dia"] }),
        queryClient.invalidateQueries({ queryKey: ["consulta-os"] }),
        queryClient.invalidateQueries({ queryKey: ["ordens_servico"] }),
        queryClient.invalidateQueries({ queryKey: ["order-directory"] }),
        queryClient.invalidateQueries({ queryKey: ["agenda_entregas"] }),
        queryClient.invalidateQueries({ queryKey: ["route-stop-candidates"] }),
        queryClient.invalidateQueries({ queryKey: ["delivery-rols-in-progress"] }),
      ]);
      toast.success("Local de disponibilização salvo.");
      if (result.readyForCustomer && result.deliveryQueueUpdated) {
        toast.success("ROL incluído na fila de Entregas e Coletas.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar o local do item.");
    } finally {
      setSavingItemId(null);
    }
  };

  const sendAvailabilityNotice = async (group: { orderId: string; orderNumber: string; mode: string; items: ItemDisponibilizacaoDia[] }) => {
    if (sendingOrderId || !readiness.get(group.orderId)) return;
    setSendingOrderId(group.orderId);
    try {
      await onEnviarDisponibilidade(group.orderId, group.mode, group.orderNumber);
    } finally {
      setSendingOrderId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="pdv-compact-dialog pdv-availability-dialog flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><PackageCheck className="h-5 w-5" /> Itens para disponibilização</DialogTitle>
          <DialogDescription>Selecione o prazo, informe o local das peças e avise o cliente.</DialogDescription>
        </DialogHeader>

        <form className="pdv-availability-query shrink-0" onSubmit={applyPeriod}>
          <div className="pdv-availability-query__search space-y-1.5">
            <label htmlFor="pdv-availability-search" className="text-xs font-semibold">Buscar no período</label>
            <div className="relative">
              <Search aria-hidden="true" className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input id="pdv-availability-search" className="pl-8" placeholder="Número do ROL ou cliente" value={search} onChange={(event) => setSearch(event.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pdv-availability-date-from" className="text-xs font-semibold">Data inicial</label>
            <Input id="pdv-availability-date-from" name="from" type="date" required value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} aria-invalid={invalidRange} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pdv-availability-date-to" className="text-xs font-semibold">Data final</label>
            <Input id="pdv-availability-date-to" name="to" type="date" required value={dateTo} onChange={(event) => setDateTo(event.target.value)} aria-invalid={invalidRange} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pdv-availability-filter" className="text-xs font-semibold">Situação da peça</label>
            <Select value={filter} onValueChange={(value) => setFilter(value as DisponibilizacaoFilter)}>
              <SelectTrigger id="pdv-availability-filter"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os itens</SelectItem>
                <SelectItem value="pendentes">Aguardando posição</SelectItem>
                <SelectItem value="disponiveis">Com posição</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button className="pdv-availability-query__apply" type="submit" size="sm" disabled={isFetching}>Aplicar período</Button>
          {invalidRange && <p role="alert" className="col-span-full text-xs font-medium text-destructive">A data inicial deve ser igual ou anterior à data final.</p>}
          {periodPending && !invalidRange && <p className="col-span-full text-xs text-muted-foreground">Exibindo {formatDate(appliedPeriod.from)} a {formatDate(appliedPeriod.to)}.</p>}
        </form>

        {!invalidRange && !isLoading && !isError && <div className="flex shrink-0 flex-wrap gap-2 text-sm" role="status">
          <Badge variant="secondary">{grouped.length} ROLs</Badge>
          <Badge variant="secondary">{items.length ? formatarQuantidades(quantities) : "0 itens"}</Badge>
          <Badge variant="outline">{items.filter((item) => item.disponivel).length} de {items.length} linhas com posição</Badge>
        </div>}

        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {invalidRange ? null : isLoading ? (
            <div role="status" className="py-8 text-center text-sm text-muted-foreground">Carregando itens…</div>
          ) : isError ? (
            <div role="alert" className="space-y-2 py-8 text-center text-sm text-destructive">
              <p>Não foi possível carregar os itens para disponibilização.</p>
              <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>Tentar novamente</Button>
            </div>
          ) : grouped.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">{search.trim() ? "Nenhum ROL corresponde à busca neste período." : "Nenhum item encontrado para os filtros selecionados."}</div>
          ) : (
            <div className="space-y-3 pb-2">
              {grouped.map((group) => (
                <section key={group.orderId} className="overflow-hidden rounded-xl border bg-card">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-3 py-2.5">
                    <div>
                      <p className="font-semibold">ROL {group.orderNumber} · {group.clientName}</p>
                      <p className="text-xs text-muted-foreground">Prazo {formatDate(group.date)} · {group.mode === "entrega" ? "Delivery" : "Retirada"}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={readiness.get(group.orderId) ? "secondary" : "outline"}>{readiness.get(group.orderId) ? "Pronto para o cliente" : "Disponibilização pendente"}</Badge>
                      {onOpenOrder && <Button type="button" size="sm" variant="ghost" onClick={() => onOpenOrder(group.orderNumber)}>Consultar ROL</Button>}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-9 gap-2"
                        disabled={!readiness.get(group.orderId) || !onEnviarDisponibilidade || Boolean(sendingOrderId)}
                        title={readiness.get(group.orderId) ? "Avisar o cliente que o ROL está disponível" : "Confira o local das peças e as pendências de qualidade"}
                        onClick={() => void sendAvailabilityNotice(group)}
                      >
                        <MessageCircle className="h-4 w-4" />
                        {sendingOrderId === group.orderId ? "Enviando…" : "Aviso WhatsApp"}
                      </Button>
                    </div>
                  </div>
                  <div className="divide-y">
                    {group.items.map((item) => (
                      <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium">{item.nomeProduto} <span className="text-muted-foreground">× {formatarQuantidades({ [unidadeDoItem(item.unidade)]: item.quantidade })}</span></p>
                          {item.pendenciaQualidade && <p className="text-xs font-medium text-foreground">Aguardando liberação da qualidade</p>}
                          {(item.corItem || item.observacoes) && <p className="truncate text-xs text-muted-foreground">{[item.corItem && `Cor: ${item.corItem}`, item.observacoes].filter(Boolean).join(" · ")}</p>}
                        </div>
                        {editingPosition?.itemId === item.id ? (
                          <div className="flex w-full min-w-0 items-center gap-1 sm:w-auto sm:max-w-[380px]">
                            <div className="min-w-0 flex-1">
                            <Input
                              list={`pdv-availability-storage-${positionArea}`}
                              value={editingPosition.value}
                              onChange={(event) => setEditingPosition({ ...editingPosition, value: event.target.value })}
                              placeholder="Local ou posição da peça"
                              aria-label={`Local de disponibilização de ${item.nomeProduto}`}
                              className="h-9 min-w-0"
                              autoFocus
                            />
                            {matchedStoragePosition && <span role="status" className="w-full text-[11px] text-muted-foreground">{occupancyError ? "Ocupação indisponível" : occupancyLoading ? "Consultando ocupação…" : occupiedAtPosition ? `${occupiedAtPosition} item(ns) em ROL ativo nesta posição` : "Sem ROL ativo nesta posição"}</span>}
                            </div>
                            <Button type="button" size="icon" className="h-9 w-9 shrink-0" aria-label={`Salvar local de ${item.nomeProduto}`} disabled={savingItemId === item.id} onClick={() => void savePosition()}>
                              <Check className="h-4 w-4" />
                            </Button>
                            <Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0" aria-label={`Cancelar edição de ${item.nomeProduto}`} disabled={savingItemId === item.id} onClick={() => setEditingPosition(null)}>
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            {item.disponivel ? (
                              <Badge className="gap-1 bg-emerald-600 hover:bg-emerald-600"><MapPin className="h-3 w-3" />{item.posicaoPrateleira}</Badge>
                            ) : (
                              <Badge variant="outline" className={cn("gap-1 border-warning/50 bg-warning/10 text-foreground")}><Clock3 className="h-3 w-3" />Sem posição</Badge>
                            )}
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              aria-label={`Editar local de ${item.nomeProduto}`}
                              title="Informar local de disponibilização"
                              onClick={() => setEditingPosition({ itemId: item.id, value: item.posicaoPrateleira || "" })}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
        <datalist id={`pdv-availability-storage-${positionArea}`}>
          {storagePositions.map((position) => <option key={position.id} value={position.nome_exibicao} label={occupancyError ? "Ocupação indisponível" : occupancyLoading ? "Consultando ocupação" : storageOccupancy[position.id] ? `${storageOccupancy[position.id]} item(ns) em ROL ativo` : "Sem ROL ativo"} />)}
        </datalist>
      </DialogContent>
    </Dialog>
  );
}
