import { useState, type ChangeEvent } from "react";
import { Download, Upload } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { importAllData, type EntityStats } from "@/hooks/useDataManagement";

type RecordMap = Record<string, Record<string, unknown>[]>;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function TransferenciaDados({ tenantId, tenantName, enabled, entities, exporting, onExport }: {
  tenantId: string; tenantName: string; enabled: boolean; entities: EntityStats[]; exporting: boolean; onExport: () => void;
}) {
  const [pending, setPending] = useState<RecordMap | null>(null);
  const [singleRows, setSingleRows] = useState<Record<string, unknown>[] | null>(null);
  const [singleTable, setSingleTable] = useState("");
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const queryClient = useQueryClient();
  const lookup = new Map(entities.map(e => [e.table, e.name]));
  async function reviewFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setPending(null); setSingleRows(null); setSingleTable(""); setMessage(""); setError(""); setFileName(file.name); setBusy(true);
    try {
      const json: unknown = JSON.parse(await file.text());
      if (Array.isArray(json)) {
        if (!json.length || !json.every(isRecord)) throw new Error("O arquivo precisa conter uma lista de registros.");
        if (json.some(row => row.tenant_id != null && row.tenant_id !== tenantId)) throw new Error("O arquivo contém registros de outra empresa.");
        const inferred = [...lookup.keys()].sort((a, b) => b.length - a.length).find(t => file.name.startsWith(t + "_"));
        setSingleRows(json);
        if (inferred) { setSingleTable(inferred); setPending({ [inferred]: json }); }
        return;
      }
      if (!isRecord(json)) throw new Error("Escolha um arquivo JSON exportado pela Manutenção.");
      const manifest = json.__manifest;
      if (manifest !== undefined && (!isRecord(manifest) || manifest.formatVersion !== 1 || manifest.scope !== "tenant-operational-partial"
        || (manifest.tenantId != null && manifest.tenantId !== tenantId))) throw new Error("O manifesto é incompatível com esta empresa ou versão.");
      const rows: RecordMap = {};
      for (const [table, values] of Object.entries(json)) {
        if (table === "__manifest") continue;
        if (!lookup.has(table)) throw new Error("Entidade fora do inventário: " + table);
        if (!Array.isArray(values) || !values.every(isRecord)) throw new Error("Registros inválidos em " + lookup.get(table));
        if (values.some(row => row.tenant_id != null && row.tenant_id !== tenantId)) throw new Error("O arquivo contém registros de outra empresa.");
        rows[table] = values;
      }
      if (isRecord(manifest)) {
        const counts = manifest.recordCounts;
        if (!Array.isArray(manifest.tables) || !isRecord(counts) || manifest.tables.length !== Object.keys(rows).length ||
          new Set(manifest.tables).size !== manifest.tables.length ||
          !manifest.tables.every(table => typeof table === "string" && Object.prototype.hasOwnProperty.call(rows, table) && counts[table] === rows[table].length)) {
          throw new Error("As tabelas ou quantidades do arquivo divergem do manifesto.");
        }
      }
      if (!Object.values(rows).some(group => group.length)) throw new Error("O arquivo está vazio.");
      setPending(rows);
    } catch (cause) {
      setError(cause instanceof SyntaxError ? "O arquivo não contém JSON válido." : cause instanceof Error ? cause.message : "Falha na leitura do arquivo.");
    } finally { setBusy(false); }
  }

  async function confirm() {
    if (!pending || !enabled || busy) return;
    setBusy(true);
    try {
      const result = await importAllData(pending, tenantId);
      setPending(null); setSingleRows(null);
      setMessage(`${result.imported.toLocaleString("pt-BR")} ${result.imported === 1 ? "registro importado" : "registros importados"}. ${result.skipped.toLocaleString("pt-BR")} ${result.skipped === 1 ? "ignorado" : "ignorados"}.`);
      if (result.errors.length) setError("Importação parcial. Confira estas entidades antes de repetir: " + result.errors.map(t => lookup.get(t) ?? t).join(", "));
      void queryClient.invalidateQueries();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao importar."); }
    finally { setBusy(false); }
  }

  return <div className="maintenance-transfers">
    <section className="maintenance-panel">
      <header className="maintenance-heading"><div><h2>Exportar inventário</h2><p>Baixe os dados de <strong>{tenantName}</strong> em um arquivo JSON.</p></div></header>
      <p className="text-sm">{entities.length} entidades, com manifesto e contagens. A cópia completa de produção, incluindo arquivos e contas de acesso, é feita pelo backup do servidor.</p>
      <Button disabled={exporting || busy} onClick={onExport}><Download />{exporting ? "Exportando…" : "Exportar inventário"}</Button>
      <details><summary>Ver cobertura e limites</summary><p className="mt-2 text-sm text-muted-foreground">Até 100.000 registros por entidade. Cada tabela é lida em páginas. Outras tabelas e arquivos do Storage ficam fora do JSON. Alterações simultâneas podem afetar a consistência entre páginas.</p></details>
    </section>
    <section className="maintenance-panel">
      <header className="maintenance-heading"><div><h2>Importar dados</h2><p>Confira o arquivo e a empresa de destino antes de gravar.</p></div></header>
      {enabled ? <><label className="space-y-1 text-sm font-medium">Arquivo JSON da empresa<Input type="file" accept=".json,application/json" disabled={busy || exporting} onChange={reviewFile} /></label>
        {singleRows && <label className="grid gap-1 text-sm">Entidade do arquivo avulso
          <select aria-label="Entidade do arquivo avulso" className="h-10 rounded-md px-2" value={singleTable} disabled={busy}
            onChange={e => { const table = e.target.value; setSingleTable(table); setPending(table ? { [table]: singleRows } : null); }}>
            <option value="">Escolha a entidade</option>
            {entities.map(e => <option key={e.table} value={e.table}>{e.name}</option>)}
          </select></label>}
        {pending && <div className="space-y-3"><strong>{fileName}</strong><ul className="max-h-56 divide-y overflow-auto">{Object.entries(pending).filter(([, rows]) => rows.length).map(([table,rows]) => <li key={table} className="flex justify-between gap-3 py-2 text-sm"><span>{lookup.get(table)}</span><strong>{rows.length.toLocaleString("pt-BR")}</strong></li>)}</ul>
          <p className="text-sm">Destino: <strong>{tenantName}</strong>. Registros com o mesmo identificador serão atualizados. A gravação é feita por lotes.</p>
          <div className="maintenance-actions"><Button variant="outline" disabled={busy} onClick={() => { setPending(null); setSingleRows(null); }}>Cancelar</Button><Button disabled={busy} onClick={confirm}><Upload />{busy ? "Importando…" : "Confirmar importação"}</Button></div>
        </div>}
      </> : <p className="text-sm text-muted-foreground">A importação em lote está desabilitada neste ambiente.</p>}
      {message && <p role="status" className="text-sm">{message}</p>}{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section>
  </div>;
}
