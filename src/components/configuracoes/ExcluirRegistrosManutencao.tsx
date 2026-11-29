import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search, ShieldAlert, Trash2, X } from "lucide-react";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { clientClassificationValuesForArea, normalizeClientClassification, OPERATION_LABELS } from "@/lib/operations";
import { entityDefinitions } from "@/hooks/useDataManagement";
import { toast } from "@/hooks/use-toast";

const originalFilters = {
  clientes: { label: "Clientes", filter: "Nome do cliente" },
  ordens_servico: { label: "ROLs", filter: "Número do ROL" },
  orcamentos: { label: "Orçamentos", filter: "Código do orçamento" },
  agendamentos: { label: "Agendamentos", filter: "Data do agendamento" },
};

type MaintenanceRecordType = string;
type RecordSummary = { id: string; name: string; detail: string; restriction?: string };
type SearchInput = { type: MaintenanceRecordType; term: string; from: string; to: string; operation: string };
const initialFilters = { term: "", from: "", to: "", operation: "all" };
const groups = { cadastros: "Cadastros", operacional: "Operacional", financeiro: "Financeiro", producao: "Produção" };
const entities = [...entityDefinitions].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
function isOriginal(type: string): type is keyof typeof originalFilters {
  return Object.prototype.hasOwnProperty.call(originalFilters, type);
}

const PAGE_SIZE = 50;
const dateFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
const currencyFormat = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
function operationLabel(value: string | null) {
  const operation = normalizeClientClassification(value);
  return operation ? OPERATION_LABELS[operation] : "Operação não identificada";
}
const dateLabel = (value: string) => dateFormat.format(new Date(value.length === 10 ? value + "T12:00:00Z" : value));
const statusLabel = (value: string | null) => value?.replace(/_/g, " ") ?? "Sem status";

async function clientNames(tenantId: string, rows: Array<{ cliente_id: string }>, signal: AbortSignal) {
  if (!rows.length) return new Map<string, string>();
  const ids = [...new Set(rows.map(row => row.cliente_id))];
  const { data, error } = await supabase.from("clientes").select("id, razao_social")
    .eq("tenant_id", tenantId).in("id", ids).abortSignal(signal);
  if (error) throw new Error(error.message);
  return new Map(data.map(row => [row.id, row.razao_social]));
}

async function searchRecords(tenantId: string, { type, term, from, to, operation }: SearchInput, page: number, signal: AbortSignal): Promise<RecordSummary[]> {
  if (!isOriginal(type)) {
    const { data, error } = await supabase.rpc("listar_registros_manutencao", {
      _empresa_id: tenantId, _tipo: type, _termo: term, _de: from || null, _ate: to || null, _pagina: page,
    }).abortSignal(signal);
    if (error) throw new Error(error.message);
    return data.map(row => ({
      id: row.id, name: row.titulo,
      detail: [row.detalhe, row.dia && dateLabel(row.dia), "Ref. " + row.id.slice(0, 8)].filter(Boolean).join(" · "),
    }));
  }
  const pattern = "%" + term.replace(/[\\%_*]/g, " ") + "%";

  const first = page * PAGE_SIZE;
  const last = first + PAGE_SIZE;
  const nextDay = new Date((to || "2000-01-01") + "T00:00:00Z");
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const start = from + "T00:00:00-03:00";
  const end = nextDay.toISOString().slice(0, 10) + "T00:00:00-03:00";
  const operations = clientClassificationValuesForArea(operation);
  if (type === "clientes") {
    let query = supabase.from("clientes").select("id, razao_social, classificacao, ativo, created_at")
      .eq("tenant_id", tenantId);
    if (term) query = query.ilike("razao_social", pattern);
    if (from) query = query.gte("created_at", start);
    if (to) query = query.lt("created_at", end);
    if (operation !== "all") query = query.in("classificacao", operations);
    const { data, error } = await query.order("created_at", { ascending: false }).order("id").range(first, last).abortSignal(signal);
    if (error) throw new Error(error.message);
    return data.map(row => ({
      id: row.id,
      name: row.razao_social,
      detail: [operationLabel(row.classificacao), row.ativo ? "Ativo" : "Arquivado", dateLabel(row.created_at)].join(" · "),
    }));
  }

  if (type === "ordens_servico") {
    let query = supabase.from("ordens_servico").select("id, numero, status, status_pagamento, valor_pago, pago_na_entrada, data_entrega, valor_total, operation_type, created_at, cliente_id")
      .eq("tenant_id", tenantId);
    if (term) query = query.ilike("numero", pattern);
    if (from) query = query.gte("created_at", start);
    if (to) query = query.lt("created_at", end);
    if (operation !== "all") query = query.eq("operation_type", operation === "industrial" ? "industrial" : "domestico");
    const { data, error } = await query.order("created_at", { ascending: false }).order("id").range(first, last).abortSignal(signal);
    if (error) throw new Error(error.message);
    const names = await clientNames(tenantId, data, signal);
    return data.map(row => ({
      id: row.id,
      name: "ROL " + row.numero + (names.has(row.cliente_id) ? " · " + names.get(row.cliente_id) : ""),
      detail: [operationLabel(row.operation_type), dateLabel(row.created_at), currencyFormat.format(row.valor_total ?? 0), statusLabel(row.status_pagamento)].join(" · "),
      restriction: !["retirada", "cancelada"].includes(row.status) || row.status_pagamento !== "pendente"
        || Boolean(row.valor_pago || row.pago_na_entrada || row.data_entrega) ? "ROL com pagamento ou andamento operacional." : undefined,
    }));
  }

  if (type === "orcamentos") {
    let query = supabase.from("orcamentos").select("id, codigo, status, valor_total, area_operacao, created_at, cliente_id")
      .eq("tenant_id", tenantId);
    if (term) query = query.ilike("codigo", pattern);
    if (from) query = query.gte("created_at", start);
    if (to) query = query.lt("created_at", end);
    if (operation !== "all") query = query.in("area_operacao", operations);
    const { data, error } = await query.order("created_at", { ascending: false }).order("id").range(first, last).abortSignal(signal);
    if (error) throw new Error(error.message);
    const names = await clientNames(tenantId, data, signal);
    return data.map(row => ({
      id: row.id,
      name: (row.codigo ?? "Orçamento sem código") + (names.has(row.cliente_id) ? " · " + names.get(row.cliente_id) : ""),
      detail: [operationLabel(row.area_operacao), dateLabel(row.created_at), statusLabel(row.status), currencyFormat.format(row.valor_total ?? 0)].join(" · "),
      restriction: !row.area_operacao || !["rascunho", "aberto", "cancelado"].includes(row.status)
        ? "Orçamento com operação indefinida ou em etapa protegida." : undefined,
    }));
  }

  let query = supabase.from("agendamentos").select("id, data, horario, tipo, status, recorrente, gerado_por_configuracao_cliente, operation_type, cliente_id")
    .eq("tenant_id", tenantId);
  if (from) query = query.gte("data", from);
  if (to) query = query.lte("data", to);
  if (operation !== "all") query = query.eq("operation_type", operation === "industrial" ? "industrial" : "domestico");
  const { data, error } = await query.order("data", { ascending: false }).order("id").range(first, last).abortSignal(signal);
  if (error) throw new Error(error.message);
  const names = await clientNames(tenantId, data, signal);
  return data.map(row => ({
    id: row.id,
    name: (names.get(row.cliente_id) ?? "Agendamento") + " · " + statusLabel(row.tipo),
    detail: [operationLabel(row.operation_type), dateLabel(row.data) + " " + (row.horario?.slice(0, 5) ?? ""), statusLabel(row.status)].join(" · "),
    restriction: !row.operation_type || !["agendado", "cancelado"].includes(row.status ?? "")
      || row.recorrente || row.gerado_por_configuracao_cliente ? "Agendamento recorrente ou em etapa protegida." : undefined,
  }));
}

export function ExcluirRegistrosManutencao() {
  const { activeTenant, user } = useAuth();
  const tenantId = activeTenant?.id;
  const queryClient = useQueryClient();
  const catalog = useQuery({
    queryKey: ["maintenance-entities", user?.id, tenantId],
    enabled: Boolean(tenantId && user),
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("entidades_exclusao_seletiva", { _empresa_id: tenantId! }).abortSignal(signal);
      if (error) throw new Error(error.message);
      return data;
    },
  });
  const [chosenType, setType] = useState("");
  const type = chosenType || (catalog.data?.includes("ordens_servico") ? "ordens_servico" : catalog.data?.[0] ?? "");
  const reviewButton = useRef<HTMLButtonElement>(null);
  const allowed = (catalog.data ?? []).includes(type);
  const entityLabel = entities.find(entity => entity.table === type)?.name;
  const protectedEntities = entities.filter(entity => !catalog.data?.includes(entity.table));
  const [draft, setDraft] = useState(initialFilters);
  const [page, setPage] = useState(0);
  const [appliedSearch, setSearch] = useState<SearchInput | null>(null);
  const search = appliedSearch ?? (type ? { type, ...initialFilters } : null);
  const [selected, setSelected] = useState<Map<string, RecordSummary>>(new Map());
  const [showSelected, setShowSelected] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");

  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["maintenance-records", user?.id, tenantId, search, page],
    queryFn: ({ signal }) => searchRecords(tenantId!, search!, page, signal),
    enabled: Boolean(tenantId && user && allowed && search?.type === type),
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 0,
  });

  const rows = data?.slice(0, PAGE_SIZE) ?? [];
  const filtersChanged = search != null && (search.term !== draft.term.trim() || search.from !== draft.from
    || search.to !== draft.to || search.operation !== draft.operation);
  const selectedRows = [...selected.values()];
  const displayedRows = showSelected ? selectedRows : rows;
  const available = rows.filter(row => !row.restriction);
  const allMarked = available.length > 0 && available.every(row => selected.has(row.id));
  const invalidDates = !!draft.from && !!draft.to && draft.from > draft.to;

  const collection = useRef<AbortController | null>(null);
  const [collecting, setCollecting] = useState(false);
  useEffect(() => () => collection.current?.abort(), [tenantId, type]);

  async function markFiltered() {
    if (!tenantId || !search || !allowed || filtersChanged || collection.current) return;
    const controller = new AbortController();
    collection.current = controller;
    setCollecting(true);
    try {
      const records = new Map<string, RecordSummary>();
      for (let index = 0; ; index++) {
        const batch = await searchRecords(tenantId, search, index, controller.signal);
        for (const row of batch.slice(0, PAGE_SIZE)) {
          if (!row.restriction) records.set(row.id, row);
        }
        if (batch.length <= PAGE_SIZE) break;
      }
      if (!controller.signal.aborted) toggle([...records.values()], true);
    } catch (cause) {
      if (!controller.signal.aborted) toast({ title: "Falha ao marcar o filtro", description: cause instanceof Error ? cause.message : "Tente novamente.", variant: "destructive" });
    } finally {
      collection.current = null;
      setCollecting(false);
    }
  }

  const remove = useMutation({
    retry: false,
    networkMode: "always",
    mutationFn: async ({ recordType, ids, phrase }: { recordType: MaintenanceRecordType; ids: string[]; phrase: string }) => {
      if (!navigator.onLine) throw new Error("Conecte-se à internet e revise a seleção para excluir.");
      if (!tenantId || !ids.length || phrase !== "EXCLUIR") {
        throw new Error("Selecione os registros e confirme a exclusão.");
      }
      const { data: deleted, error: failure } = await supabase.rpc("excluir_lote_marcado", {
        _empresa_id: tenantId,
        _tipo: recordType,
        _ids: ids,
        _confirmacao: phrase,
      });
      if (failure?.code === "23503" && !failure.message.startsWith("Este cliente possui dados vinculados") && !failure.message.startsWith("A seleção possui registros vinculados")) {
        throw new Error("Um dos registros possui vínculos. Confira o cadastro no módulo de origem.");
      }
      if (failure?.code === "55P03") throw new Error("Outro atendimento está alterando um dos registros. Atualize a consulta e tente novamente.");
      if (failure) throw new Error(failure.message);
      return deleted;
    },
    onSuccess: (deleted) => {
      setDialogOpen(false);
      setPage(0);
      setSelected(new Map());
      setShowSelected(false);
      setConfirmation("");
      void queryClient.invalidateQueries();
      toast({ title: "Exclusão concluída", description: deleted === 1 ? "1 registro excluído." : deleted + " registros excluídos." });
    },
  });

  function resetSelection() {
    setSelected(new Map());
    setShowSelected(false);
    setConfirmation("");
    remove.reset();
  }

  function chooseType(nextType: MaintenanceRecordType) {
    setType(nextType);
    setDraft(initialFilters);
    setPage(0);
    setSearch(nextType ? { type: nextType, ...initialFilters } : null);
    resetSelection();
  }

  function toggle(records: RecordSummary[], checked: boolean) {
    setConfirmation("");
    setSelected(current => {
      const next = new Map(current);
      for (const row of records) {
        if (!checked) next.delete(row.id);
        else if (!row.restriction) next.set(row.id, row);
      }
      return next;
    });
  }

  return (
    <Card className="space-y-4 p-4 sm:p-6">
      <div>
        <h2 className="text-lg font-semibold">Excluir registros selecionados</h2>
        <p className="text-sm text-muted-foreground">
          Marque as linhas que deseja excluir. Você pode juntar registros de várias páginas da mesma entidade em <strong>{activeTenant?.name}</strong>.
        </p>
      </div>
      <form onSubmit={event => {
        event.preventDefault();
        if (invalidDates || !allowed) return;
        remove.reset();
        const next = { type, ...draft, term: draft.term.trim() };
        if (page === 0 && JSON.stringify(search) === JSON.stringify(next)) void refetch();
        setPage(0);
        setSearch(next);
        setShowSelected(false);
      }}>
        <fieldset disabled={collecting} className="flex flex-wrap items-end gap-3">
        <div className="grid w-full gap-1.5 sm:w-auto">
          <label className="text-sm font-medium" htmlFor="maintenance-record-type">Entidade</label>
          <select id="maintenance-record-type" className="h-10 max-w-full rounded-md border border-input bg-background px-3 text-sm"
            value={allowed ? type : ""} disabled={!catalog.data?.length} onChange={event => chooseType(event.target.value)}>
            {!allowed && <option value="">{catalog.isLoading ? "Carregando entidades…" : "Escolha uma entidade"}</option>}
            {Object.entries(groups).map(([key, name]) => {
              const options = entities.filter(entity => entity.category === key && catalog.data?.includes(entity.table));
              return options.length > 0 && <optgroup key={key} label={name}>
                {options.map(entity => <option key={entity.table} value={entity.table}>{entity.name}</option>)}
              </optgroup>;
            })}
          </select>
        </div>
        {allowed && <>
        {type !== "agendamentos" && <div className="min-w-0 basis-full space-y-1.5 sm:min-w-44 sm:basis-auto sm:flex-1">
          <label className="block text-sm font-medium" htmlFor="maintenance-record-search">{isOriginal(type) ? originalFilters[type].filter : "Buscar por nome, referência ou detalhe"}</label>
          <Input id="maintenance-record-search" type="search"
            value={draft.term} maxLength={100} onChange={event => setDraft({ ...draft, term: event.target.value })} />
        </div>}
        {isOriginal(type) && <label className="grid gap-1 text-sm">Operação<select aria-label="Operação dos registros" className="h-10 rounded-md px-2" value={draft.operation}
          onChange={e => setDraft({ ...draft, operation: e.target.value })}><option value="all">Todas</option><option value="domestico">Doméstico</option><option value="industrial">Industrial</option></select></label>}
        <label className="grid gap-1 text-sm">{type === "agendamentos" ? "Agendado de" : type === "eventos_agenda" ? "Evento de" : "Cadastro de"}<Input type="date" value={draft.from} max={draft.to || undefined} onChange={e => setDraft({ ...draft, from: e.target.value })} /></label>
        <label className="grid gap-1 text-sm">Até<Input type="date" value={draft.to} min={draft.from || undefined} onChange={e => setDraft({ ...draft, to: e.target.value })} /></label>
        <Button type="submit" disabled={!tenantId || isFetching || invalidDates}><Search className="mr-2 h-4 w-4" />Buscar registros</Button>
        {search && (draft.term || draft.from || draft.to || draft.operation !== "all") && <Button type="button" variant="ghost" onClick={() => {
          setDraft(initialFilters);
          setSearch({ type, ...initialFilters });
          setPage(0);
          setShowSelected(false);
        }}>Limpar filtros</Button>}
        </>}
        </fieldset>
      </form>
      {allowed && <div className="maintenance-selection" data-active={selected.size > 0}>
        <div aria-live="polite">
          <strong>{selected.size === 1 ? "1 registro marcado" : selected.size + " registros marcados"}</strong>
          <span>{entityLabel} · Seleção mantida ao passar de página</span>
        </div>
        <div className="maintenance-actions">
          {selected.size > 0 && <Button type="button" variant="ghost" size="sm" disabled={collecting} onClick={resetSelection}>Desmarcar tudo</Button>}
          <Button ref={reviewButton} type="button" variant="destructive" size="sm"
            disabled={!selected.size || remove.isPending || collecting}
            onClick={() => { remove.reset(); setConfirmation(""); setDialogOpen(true); }}>
            <Trash2 className="h-4 w-4" />Excluir marcados ({selected.size})
          </Button>
        </div>
      </div>}
      {catalog.error && <Alert variant="destructive"><AlertTitle>Falha ao carregar entidades</AlertTitle>
        <AlertDescription>{catalog.error.message} <Button size="sm" variant="outline" onClick={() => void catalog.refetch()}>Tentar novamente</Button></AlertDescription>
      </Alert>}
      {catalog.data && !catalog.data.length && <p role="status">Nenhuma entidade disponível para seu perfil.</p>}
      {filtersChanged && <p role="status" className="text-sm text-muted-foreground">Clique em Buscar registros para aplicar os filtros alterados.</p>}
      {isFetching && <p role="status" className="text-sm text-muted-foreground">Consultando registros…</p>}
      {error && <Alert variant="destructive">
        <AlertTitle>Não foi possível consultar os registros</AlertTitle>
        <AlertDescription>{error.message}</AlertDescription>
      </Alert>}

      {allowed && search && (
        <section className="overflow-hidden rounded-lg border" aria-label="Lista de registros">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 p-3">
            <div className="maintenance-actions" role="group" aria-label="Visualização da lista">
              <Button type="button" size="sm" variant={showSelected ? "ghost" : "secondary"} aria-pressed={!showSelected}
                onClick={() => setShowSelected(false)}>Resultados</Button>
              <Button type="button" size="sm" variant={showSelected ? "secondary" : "ghost"} aria-pressed={showSelected}
                onClick={() => setShowSelected(true)}>Marcados ({selected.size})</Button>
            </div>
            {!showSelected && <Button type="button" variant="outline" size="sm"
              disabled={collecting || isFetching || filtersChanged || !available.length}
              onClick={() => toggle(available, !allMarked)}>
              {allMarked ? "Desmarcar esta página" : "Marcar todos disponíveis nesta página"}
            </Button>}
            {!showSelected && (page > 0 || (data?.length ?? 0) > PAGE_SIZE) && <Button type="button" variant="outline" size="sm"
              disabled={collecting || isFetching || filtersChanged} onClick={() => void markFiltered()}>
              Marcar todos deste filtro
            </Button>}
            {collecting && <Button type="button" size="sm" variant="ghost" onClick={() => collection.current?.abort()}>Cancelar seleção</Button>}
          </div>
          {displayedRows.length > 0 ? <ul className="divide-y">
            {displayedRows.map(row => {
              const marked = selected.has(row.id);
              const disabled = collecting || isFetching || filtersChanged || Boolean(row.restriction);
              return <li key={row.id} className={marked ? "bg-primary/10" : "hover:bg-muted/40"}>
                <div className="flex items-center gap-2">
                  <label className="flex min-w-0 flex-1 items-start gap-3 px-4 py-3 has-[:enabled]:cursor-pointer">
                    {!showSelected && <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={marked && !row.restriction}
                      disabled={disabled} onChange={event => toggle([row], event.target.checked)} aria-label={"Selecionar " + row.name} />}
                    <span className="min-w-0 break-words">
                      <span className="block text-sm font-medium">{row.name}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{row.detail}</span>
                      {row.restriction && <span className="mt-1 flex items-start gap-1 text-xs text-destructive">
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{row.restriction}
                      </span>}
                    </span>
                  </label>
                  {showSelected && <Button type="button" variant="ghost" size="icon" className="mr-2 shrink-0"
                    aria-label={"Desmarcar " + row.name} onClick={() => toggle([row], false)}><X className="h-4 w-4" /></Button>}
                </div>
              </li>;
            })}
          </ul> : <p className="px-4 py-6 text-sm text-muted-foreground">
            {showSelected ? "Nenhum registro marcado." : isFetching ? "Carregando resultados…" : error ? "Resultados indisponíveis." : "Nenhum registro encontrado."}
          </p>}
          {!showSelected && (page > 0 || (data?.length ?? 0) > PAGE_SIZE) && (
            <nav className="maintenance-actions justify-between border-t p-3" aria-label="Páginas dos registros">
              <Button variant="outline" size="sm" disabled={!page || isFetching || filtersChanged} onClick={() => setPage(p => p - 1)}><ChevronLeft />Anterior</Button>
              <span className="text-sm">Página {page + 1}</span>
              <Button variant="outline" size="sm" disabled={(data?.length ?? 0) <= PAGE_SIZE || isFetching || filtersChanged} onClick={() => setPage(p => p + 1)}>Próxima<ChevronRight /></Button>
            </nav>
          )}
        </section>
      )}

      {catalog.data && protectedEntities.length > 0 && <details className="border-t pt-3 text-sm text-muted-foreground">
        <summary className="cursor-pointer font-medium">Entidades sem exclusão individual neste perfil ({protectedEntities.length})</summary>
        <p className="mt-2">A disponibilidade depende da permissão do módulo e das regras de exclusão do banco.</p>
        <ul className="mt-2 grid list-inside list-disc gap-x-4 sm:grid-cols-2">
          {protectedEntities.map(entity => <li key={entity.table}>{entity.name}</li>)}
        </ul>
      </details>}
      <AlertDialog open={dialogOpen} onOpenChange={open => { if (!remove.isPending) setDialogOpen(open); }}>
        <AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); reviewButton.current?.focus(); }} className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar exclusão</AlertDialogTitle>
            <AlertDialogDescription>
              {activeTenant?.name} · {entityLabel} · {selectedRows.length} selecionado(s).
              A exclusão é definitiva. Se houver um impedimento, a seleção inteira será preservada.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="max-h-36 list-disc overflow-y-auto pl-5 text-sm">
            {selectedRows.map(row => <li key={row.id}>{row.name} · {row.detail}</li>)}
          </ul>
          <div className="space-y-1.5">
            <label htmlFor="maintenance-delete-confirmation" className="block text-sm font-medium">Digite EXCLUIR para confirmar</label>
            <Input id="maintenance-delete-confirmation" value={confirmation} autoComplete="off" maxLength={20}
              disabled={remove.isPending} onChange={event => setConfirmation(event.target.value.toUpperCase())} />
          </div>
          {remove.error && <Alert variant="destructive">
            <AlertTitle>Não foi possível concluir a exclusão</AlertTitle>
            <AlertDescription>{remove.error.message}</AlertDescription>
          </Alert>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Cancelar</AlertDialogCancel>
            <Button variant="destructive" className="maintenance-danger" disabled={!allowed || confirmation !== "EXCLUIR" || remove.isPending || !selectedRows.length}
              onClick={() => search && remove.mutate({
                recordType: search.type, ids: selectedRows.map(row => row.id), phrase: confirmation,
              })}>
              {remove.isPending ? "Excluindo…" : "Excluir " + selectedRows.length + (selectedRows.length === 1 ? " registro" : " registros")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
