import { ResumoConfiguracao } from "./ResumoConfiguracao";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Database, Download, FileJson, RefreshCcw, Search, Table, Trash2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { exportAllData, exportEntityData, useDataManagement, type EntityStats } from "@/hooks/useDataManagement";
import { downloadCsv } from "@/lib/csvExport";
import { canEmptyEntity, RevisarExclusaoEntidades } from "./RevisarExclusaoEntidades";
import { TransferenciaDados } from "./TransferenciaDados";

const categories = { operacional: "Operação", producao: "Produção", financeiro: "Financeiro", cadastros: "Cadastros" } as const;
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
const number = (n: number) => n.toLocaleString("pt-BR");
const eligible = (e: EntityStats) => e.count > 0 && canEmptyEntity(e.table);

function downloadJson(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ConfiguracoesDados({ transfer = false }: { transfer?: boolean }) {
  const { activeTenant, user } = useAuth();
  const tenantId = activeTenant?.id ?? "";
  const { data, error, isLoading, refetch, isFetching } = useDataManagement(tenantId, user?.id ?? "");
  const [term, setTerm] = useState("");
  const [category, setCategory] = useState("all");
  const [visibility, setVisibility] = useState("filled");
  const [selected, setSelected] = useState<string[]>([]);
  const [review, setReview] = useState<string[] | null>(null);
  const [busy, setBusy] = useState("");
  const selection = (data?.entities ?? []).filter(e => selected.includes(e.table) && eligible(e));
  const total = selection.reduce((sum, e) => sum + e.count, 0);
  const filtered = useMemo(() => (data?.entities ?? []).filter(e =>
    (category === "all" || e.category === category)
    && (visibility === "all" || (visibility === "filled" && e.count > 0)
      || (visibility === "empty" && !e.count) || (visibility === "selected" && selected.includes(e.table)))
    && normalize(e.name + " " + e.description + " " + e.table).includes(normalize(term))
  ).sort((a, b) => a.name.localeCompare(b.name, "pt-BR")), [data, category, visibility, term, selected]);
  const visibleEligible = filtered.filter(eligible);
  const markedVisible = visibleEligible.filter(e => selected.includes(e.table)).length;

  function mark(tables: string[], checked: boolean) {
    setSelected(current => checked ? [...new Set([...current, ...tables])] : current.filter(t => !tables.includes(t)));
  }

  async function exportRows(entity: EntityStats | null, format: "json" | "csv", tables?: string[]) {
    if (busy || !tenantId) return;
    const id = (entity?.table ?? "inventario") + format;
    setBusy(id);
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const filename = (entity?.table ?? "exportacao_parcial") + "_" + tenantId + "_" + stamp;
      if (entity) {
        const rows = await exportEntityData(entity.table, undefined, undefined, tenantId);
        if (format === "csv") {
          const headers = Object.keys(rows[0] ?? {});
          downloadCsv(filename + ".csv", rows, headers.map(header => ({
            header, value: row => {
              const v = row[header];
              return v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
            },
          })));
        } else downloadJson(filename, rows);
      } else downloadJson(filename, await exportAllData(tenantId, tables));
      toast({ title: "Arquivo exportado" });
    } catch (cause) {
      toast({ title: "Falha na exportação", description: cause instanceof Error ? cause.message : "Tente novamente.", variant: "destructive" });
    } finally { setBusy(""); }
  }

  if (isLoading) return <p role="status">Consultando o inventário da empresa…</p>;
  if (!data || error) return <div className="maintenance-panel"><p role="alert">{error?.message ?? "Selecione uma empresa para consultar os dados."}</p>
    <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>Tentar novamente</Button></div>;

  if (transfer) return <TransferenciaDados tenantId={tenantId} tenantName={activeTenant?.name ?? ""}
    enabled={data.destructiveEnabled} entities={data.entities} exporting={!!busy}
    onExport={() => void exportRows(null, "json")} />;

  return <section className="maintenance-panel" aria-labelledby="maintenance-inventory">
    <header className="maintenance-heading">
      <div><h2 id="maintenance-inventory">Inventário de entidades</h2>
        <p>Marque as entidades para excluir todos os registros delas em <strong>{activeTenant?.name}</strong>.</p></div>
      <div className="maintenance-actions">
        <Button asChild variant="outline" size="sm"><Link to="?tab=exclusao">Escolher registros individuais</Link></Button>
        <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCcw aria-hidden="true" />{isFetching ? "Atualizando…" : "Atualizar"}
        </Button>
      </div>
    </header>
    <ResumoConfiguracao itens={[
      { rotulo: "Entidades no inventário", valor: data.entities.length },
      { rotulo: "Registros da empresa", valor: data.totalRecords },
      { rotulo: "Entidades com registros", valor: data.entities.filter(entity => entity.count > 0).length },
    ]} />
    <div className="inventory-layout"><div className="inventory-directory">
    <div className="maintenance-filters">
      <label><span>Buscar entidade</span><span className="relative block"><Search className="maintenance-search-icon" aria-hidden="true" />
        <Input className="pl-9" type="search" placeholder="Nome ou descrição" value={term} onChange={e => setTerm(e.target.value)} /></span></label>
      <label><span>Categoria</span><select aria-label="Categoria das entidades" value={category} onChange={e => setCategory(e.target.value)}>
        <option value="all">Todas as categorias</option>{Object.entries(categories).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label><span>Mostrar</span><select aria-label="Mostrar entidades" value={visibility} onChange={e => setVisibility(e.target.value)}>
        <option value="all">Todas as entidades</option><option value="filled">Com registros</option><option value="empty">Vazias</option><option value="selected">Marcadas</option>
      </select></label>
    </div>
    <div className="maintenance-selection" data-active={selection.length > 0}>
      <div aria-live="polite"><strong>{number(selection.length)} {selection.length === 1 ? "entidade marcada" : "entidades marcadas"}</strong><span>{number(total)} {total === 1 ? "registro" : "registros"} na seleção</span></div>
      <div className="maintenance-actions">
        {selected.length > 0 && <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Desmarcar tudo</Button>}
        <Button size="sm" variant="outline" disabled={!selection.length || !!busy} onClick={() => void exportRows(null, "json", selection.map(e => e.table))}>
          <Download aria-hidden="true" />{busy === "inventariojson" ? "Exportando…" : "Exportar seleção"}</Button>
        <Button size="sm" variant="destructive" className="maintenance-danger" disabled={!selection.length || !!busy} onClick={() => setReview(selection.map(e => e.table))}>
          <Trash2 aria-hidden="true" />Esvaziar entidades marcadas</Button>
      </div>
    </div>
    <label className="maintenance-select-all"><Checkbox aria-label="Marcar todas as entidades disponíveis no filtro"
      checked={markedVisible && markedVisible < visibleEligible.length ? "indeterminate" : !!markedVisible}
      disabled={!visibleEligible.length} onCheckedChange={checked => mark(visibleEligible.map(e => e.table), checked === true)} />
      Marcar todas deste filtro ({visibleEligible.length})</label>
    {!filtered.length && <p className="py-4 text-muted-foreground" role="status">Nenhuma entidade corresponde aos filtros.</p>}
    {Object.entries(categories).map(([key,label]) => {
      const rows = filtered.filter(e => e.category === key);
      if (!rows.length) return null;
      return <section key={key} className="maintenance-group"><h3>{label}<span>{rows.length} {rows.length === 1 ? "entidade" : "entidades"}</span></h3>
        <ul>{rows.map(entity => <li key={entity.table} className="maintenance-entity" data-selected={selected.includes(entity.table) && eligible(entity)}>
          <div><strong>{entity.name}</strong><small>{entity.description}</small></div>
          <span className="maintenance-count">{number(entity.count)} {entity.count === 1 ? "registro" : "registros"}</span>
          <div className="maintenance-actions">
            {canEmptyEntity(entity.table) ? <label><Checkbox aria-label={`Marcar ${entity.name} para esvaziar`}
              checked={eligible(entity) && selected.includes(entity.table)} disabled={!entity.count}
              onCheckedChange={v => mark([entity.table], v === true)} />Marcar</label> : <small>Acesso protegido</small>}
            <Button variant="outline" size="sm" aria-label={`Exportar ${entity.name} em CSV`} disabled={!entity.count || !!busy} onClick={() => void exportRows(entity, "csv")}><Table />CSV</Button>
            <Button variant="outline" size="sm" aria-label={`Exportar ${entity.name} em JSON`} disabled={!entity.count || !!busy} onClick={() => void exportRows(entity, "json")}><FileJson />JSON</Button>
          </div>
        </li>)}</ul>
      </section>;
    })}
    {selection.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
      <p className="text-sm">{number(selection.length)} entidade(s) marcada(s) · {number(total)} registro(s)</p>
      <Button type="button" variant="destructive" className="maintenance-danger" disabled={!!busy}
        onClick={() => setReview(selection.map(e => e.table))}>
        <Trash2 aria-hidden="true" />Esvaziar entidades marcadas
      </Button>
    </div>}
    </div><aside className="inventory-tools">
      <section><Database aria-hidden="true"/><h3>Exportação e importação</h3><p>Transferir os dados da empresa em CSV ou JSON.</p><Button asChild variant="outline"><Link to="?tab=transferencia">Abrir transferência</Link></Button></section>
      <section><Trash2 aria-hidden="true"/><h3>Exclusão seletiva</h3><p>Escolha registros individuais e confira a seleção antes de excluir.</p><Button asChild variant="outline"><Link to="?tab=exclusao">Selecionar registros</Link></Button></section>
      <section><Table aria-hidden="true"/><h3>Histórico de exclusões</h3><Button asChild variant="outline"><Link to="?tab=historico-exclusoes">Consultar histórico</Link></Button></section>
    </aside></div>
    <p className="maintenance-footnote"><Database aria-hidden="true" />{number(data.totalRecords)} registros em {data.entities.length} entidades do inventário da empresa.</p>
    {review && <RevisarExclusaoEntidades key={review.join(",")} tables={review} entities={data.entities}
      onInclude={extra => setReview([...new Set([...review, ...extra])])} onClose={() => setReview(null)}
      onDeleted={() => { setSelected([]); setReview(null); }} />}
  </section>;
}
