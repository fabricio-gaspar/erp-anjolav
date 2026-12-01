import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CorePdvError, type PositionValues, type StoragePosition } from "@/lib/corePdvClient";
import type { CustomerSearchArea } from "@/lib/coreCustomerClient";
import { useCoreAuth } from "./CoreAuthProvider";

const blank = (): PositionValues => ({ tipo: "cabideiro", codigo: "", nome_exibicao: "", ordem: 0, ativo: true });
const valuesOf = ({ tipo, codigo, nome_exibicao, ordem, ativo }: StoragePosition): PositionValues => ({ tipo, codigo, nome_exibicao, ordem, ativo });

export function CorePdvStorageSettings({ tenantId, area, onChanged }: { tenantId: string; area: CustomerSearchArea; onChanged: () => void }) {
  const auth = useCoreAuth();
  const scope = { tenantId, area };
  const pendingKey = `anjolav-dev-storage-position:${auth.state.accountId}:${tenantId}:${area}`;
  const setPending = (pending: boolean) => { try { if (pending) sessionStorage.setItem(pendingKey, "1"); else sessionStorage.removeItem(pendingKey); return true; } catch { return false; } };
  const [items, setItems] = useState<StoragePosition[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [editing, setEditing] = useState<StoragePosition | null>(null);
  const [form, setForm] = useState<PositionValues>(blank);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(() => { try { return sessionStorage.getItem(pendingKey) === "1"; } catch { return true; } });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function load(next = 1) {
    setBusy(true); setError("");
    try {
      const result = await auth.pdv(client => client.storagePositions(scope, "manage-list", next));
      setItems(previous => next === 1 ? result.items : [...previous, ...result.items]); setPage(next); setMore(result.hasMore);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Catálogo indisponível."); }
    finally { setBusy(false); }
  }
  async function mutate(change: () => Promise<unknown>) {
    if (busy || uncertain) return;
    setBusy(true); setError(""); setNotice("");
    if (!setPending(true)) { setUncertain(true); setError("Armazenamento de sessão indisponível; escrita bloqueada."); setBusy(false); return; }
    try { await change(); setPending(false); setEditing(null); setForm(blank()); setItems([]); setPage(0); setMore(false); setNotice("Operação confirmada. Atualize o catálogo para conferir."); onChanged(); }
    catch (caught) {
      if (!(caught instanceof CorePdvError) || caught.uncertain || caught.status === 409) setUncertain(true);
      else setPending(false);
      setError(caught instanceof Error ? caught.message : "Operação indisponível.");
    } finally { setBusy(false); }
  }
  return <details className="rounded-lg border p-4"><summary className="cursor-pointer font-bold">Configurar posições deste setor</summary>
    <div className="mt-3 space-y-3"><p className="text-sm">Cadastro disponível a quem possui acesso às configurações e à operação selecionada. ROLs antigos conservam o texto da posição.</p>
      <Button type="button" variant="outline" disabled={busy} onClick={() => void load()}>Atualizar catálogo</Button>
      {error && <p role="alert" className="text-destructive">{error}</p>}{notice && <p role="status">{notice}</p>}
      {uncertain && <div role="alert" className="space-y-2 rounded border border-amber-600 p-2"><p>Confira o catálogo antes de tentar novamente; o resultado pode ter mudado.</p><Button variant="outline" disabled={busy || page === 0} onClick={() => { if (setPending(false)) { setUncertain(false); setEditing(null); setForm(blank()); } }}>Já conferi o catálogo</Button></div>}
      <div className="grid gap-2 sm:grid-cols-2"><label>Tipo<select className="block w-full rounded border bg-background p-2" value={form.tipo} onChange={event => setForm({ ...form, tipo: event.target.value as PositionValues["tipo"] })}><option value="cabideiro">Cabideiro</option><option value="balcao">Balcão</option><option value="prateleira">Prateleira / apoio</option></select></label>
        <label>Código<Input maxLength={80} value={form.codigo} onChange={event => setForm({ ...form, codigo:event.target.value })} /></label>
        <label>Nome exibido<Input maxLength={100} value={form.nome_exibicao} onChange={event => setForm({ ...form, nome_exibicao:event.target.value })} /></label>
        <label>Ordem<Input type="number" min={0} max={2147483647} value={form.ordem} onChange={event => setForm({ ...form, ordem:Number(event.target.value) })} /></label>
        <label><input type="checkbox" checked={form.ativo} onChange={event => setForm({ ...form, ativo:event.target.checked })} /> Ativa</label>
      </div><div className="flex flex-wrap gap-2"><Button disabled={busy || uncertain || !form.codigo.trim() || !form.nome_exibicao.trim()} onClick={() => void mutate(() => auth.pdv(client => client.changeStoragePosition(scope, editing ? { action:"update", id:editing.id, expected:valuesOf(editing), values:form } : { action:"create", values:form })))}>{editing ? "Salvar alterações" : "Criar posição"}</Button>
      {editing && <Button variant="outline" disabled={busy} onClick={() => { setEditing(null); setForm(blank()); }}>Cancelar edição</Button>}
      <Button variant="outline" disabled={busy || uncertain} onClick={() => { if (window.confirm("Adicionar posições padrão que ainda não existem neste setor?")) void mutate(() => auth.pdv(client => client.changeStoragePosition(scope, { action:"seed" }))); }}>Carregar padrão</Button></div>
      <ul className="max-h-80 space-y-1 overflow-auto">{items.map(item => <li key={item.id} className="flex flex-wrap items-center gap-2 rounded border p-2"><span className="flex-1">{item.nome_exibicao} · {item.codigo} · {item.ativo ? "Ativa" : "Inativa"}</span><Button size="sm" variant="outline" disabled={busy || uncertain} onClick={() => { setEditing(item); setForm(valuesOf(item)); }}>Editar</Button><Button size="sm" variant="outline" disabled={busy || uncertain} onClick={() => { if (window.confirm(`Excluir ${item.nome_exibicao}? ROLs antigos conservarão o texto.`)) void mutate(() => auth.pdv(client => client.changeStoragePosition(scope, { action:"delete", id:item.id, expected:valuesOf(item) }))); }}>Excluir</Button></li>)}</ul>
      {more && <Button variant="outline" disabled={busy} onClick={() => void load(page + 1)}>Mais posições</Button>}
    </div></details>;
}
