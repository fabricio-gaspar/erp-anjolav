import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { FinanceItem, FinanceKind, FinanceValues } from "@/lib/coreAdminFinanceSettingsClient";
import { useCoreAuth } from "./CoreAuthProvider";

const colors = ["slate", "red", "orange", "amber", "yellow", "lime", "green", "emerald", "teal", "cyan", "blue", "indigo", "violet", "purple", "pink", "rose"];
function Content({ tenantId }: { tenantId: string }) {
  const auth = useCoreAuth();
  const [kind, setKind] = useState<FinanceKind>("category");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<FinanceItem[]>([]);
  const [more, setMore] = useState(false);
  const [editing, setEditing] = useState<FinanceItem | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(""); const [type, setType] = useState<"receita" | "despesa">("despesa");
  const [color, setColor] = useState("slate"); const [order, setOrder] = useState("100"); const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    setBusy(true); setItems([]); setMore(false);
    auth.financeSettings(client => client.list(tenantId, kind, page)).then(result => { if (current) { setItems(result.items); setMore(result.hasMore); } }).catch(e => { if (current) setError(e instanceof Error ? e.message : "Consulta indisponível."); }).finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
    // Reload only on explicit navigation, save, or workspace change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, kind, page, revision]);
  function edit(record: FinanceItem | null) {
    setEditing(record); setName(record?.nome ?? ""); setType(record && "tipo" in record ? record.tipo : "despesa");
    setColor(record && "cor" in record ? record.cor ?? "slate" : "slate"); setOrder(record && "ordem" in record ? String(record.ordem) : "100");
    setDescription(record && "descricao" in record ? record.descricao ?? "" : ""); setOpen(true); setError(""); setNotice("");
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    const number = Number(order);
    if (!name.trim() || (kind === "category" && (!Number.isSafeInteger(number) || number < -2147483648 || number > 2147483647))) { setError("Confira nome e ordem."); return; }
    const values: FinanceValues = kind === "category" ? { nome: name, tipo: type, cor: color, ordem: number, ativo: editing?.ativo ?? true } : { nome: name, descricao: description || null, ativo: editing?.ativo ?? true };
    setBusy(true); setError("");
    try { await auth.financeSettings(client => client.save(tenantId, kind, values, editing ?? undefined)); setNotice("Registro salvo."); }
    catch (e) { setError(e instanceof Error ? e.message : "Alteração indisponível."); }
    finally { setOpen(false); setEditing(null); setRevision(x => x + 1); }
  }
  async function changeStatus(record: FinanceItem) {
    if (busy || !window.confirm(`${record.ativo ? "Arquivar" : "Reativar"} ${record.nome}?`)) return;
    const values: FinanceValues = "tipo" in record ? { nome: record.nome, tipo: record.tipo, cor: record.cor, ordem: record.ordem, ativo: !record.ativo } : { nome: record.nome, descricao: record.descricao, ativo: !record.ativo };
    setBusy(true); setError(""); setNotice("");
    try { await auth.financeSettings(client => client.save(tenantId, kind, values, record)); setNotice("Situação atualizada; histórico preservado."); }
    catch (e) { setError(e instanceof Error ? e.message : "Alteração indisponível."); }
    finally { setRevision(x => x + 1); }
  }
  return <main className="mx-auto max-w-4xl space-y-4 p-6">
    <header className="flex justify-between gap-4"><div><h1 className="text-2xl font-bold">Configurações financeiras</h1><p>Organize categorias e centros de custo preservando o histórico.</p></div><Button asChild variant="outline"><Link to="/">Início</Link></Button></header>
    <nav className="flex gap-2" aria-label="Cadastros financeiros"><Button variant={kind === "category" ? "default" : "outline"} disabled={busy} onClick={() => { setKind("category"); setPage(1); setOpen(false); setError(""); setNotice(""); }}>Categorias</Button><Button variant={kind === "center" ? "default" : "outline"} disabled={busy} onClick={() => { setKind("center"); setPage(1); setOpen(false); setError(""); setNotice(""); }}>Centros de custo</Button></nav>
    {error && <p role="alert" className="text-destructive">{error}</p>}{notice && <p role="status">{notice}</p>}
    <Button onClick={() => edit(null)} disabled={busy}>{kind === "category" ? "Nova categoria" : "Novo centro"}</Button>
    {busy && <p>Carregando…</p>}{!busy && !error && !items.length && <p>Nenhum registro nesta página.</p>}
    <ul className="space-y-2">{items.map(record => <li className="rounded border p-3" key={record.id}><div><strong>{record.nome}</strong> · {record.ativo ? "Ativo" : "Arquivado"}{"tipo" in record ? ` · ${record.tipo} · ${record.cor ?? "slate"} · ordem ${record.ordem}` : record.descricao ? ` · ${record.descricao}` : ""}</div><div className="mt-2 flex gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => edit(record)}>Editar</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void changeStatus(record)}>{record.ativo ? "Arquivar" : "Reativar"}</Button></div></li>)}</ul>
    <div className="flex items-center gap-2"><Button variant="outline" disabled={busy || page === 1} onClick={() => { setError(""); setPage(x => x - 1); }}>Anterior</Button><span>Página {page}</span><Button variant="outline" disabled={busy || !more || page === 400} onClick={() => { setError(""); setPage(x => x + 1); }}>Próxima</Button></div>
    {open && <form onSubmit={e => void save(e)} className="space-y-3 rounded border p-4"><h2 className="font-bold">{editing ? "Editar" : "Novo cadastro"}</h2><label className="block">Nome<Input value={name} maxLength={120} required onChange={e => setName(e.target.value)} /></label>
      {kind === "category" ? <><label className="block">Tipo <select value={type} disabled={!!editing} onChange={e => setType(e.target.value as "receita" | "despesa")}><option value="despesa">Despesa</option><option value="receita">Receita</option></select></label><label className="block">Cor <select value={color} onChange={e => setColor(e.target.value)}>{!colors.includes(color) && <option value={color}>{color}</option>}{colors.map(c => <option key={c}>{c}</option>)}</select></label><label className="block">Ordem<Input type="number" required step="1" value={order} onChange={e => setOrder(e.target.value)} /></label></> : <label className="block">Descrição<Input value={description} maxLength={1000} onChange={e => setDescription(e.target.value)} /></label>}
      <div className="flex gap-2"><Button disabled={busy}>Salvar</Button><Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancelar</Button></div></form>}
  </main>;
}
export default function CoreAdminFinanceSettings() {
  const auth = useCoreAuth();
  const tenantId = auth.state.context?.securityContext.tenantId;
  if (auth.state.context?.securityContext.isAdmin !== true || typeof tenantId !== "string") return <main role="alert">Acesso administrativo indisponível.</main>;
  return <Content key={`${auth.state.cacheScope}:${tenantId}`} tenantId={tenantId} />;
}
