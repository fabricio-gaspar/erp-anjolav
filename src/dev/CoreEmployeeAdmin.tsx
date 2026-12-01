import { useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CoreEmployee, CoreEmployeePatch } from "@/lib/coreEmployeeClient";
import { useCoreAuth } from "./CoreAuthProvider";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const days = [["seg", "Seg"], ["ter", "Ter"], ["qua", "Qua"], ["qui", "Qui"], ["sex", "Sex"], ["sab", "Sáb"], ["dom", "Dom"]] as const;
type Field = "departamento" | "data_admissao" | "carga_horaria" | "dias_trabalhados";

function EmployeeContent({ tenantId }: { tenantId: string }) {
  const auth = useCoreAuth();
  const [term, setTerm] = useState("");
  const [items, setItems] = useState<CoreEmployee[]>([]);
  const [more, setMore] = useState(false);
  const [searched, setSearched] = useState(false);
  const [selected, setSelected] = useState<CoreEmployee | null>(null);
  const [department, setDepartment] = useState("");
  const [admission, setAdmission] = useState("");
  const [hours, setHours] = useState("");
  const [workdays, setWorkdays] = useState<string[]>([]);
  const [dirty, setDirty] = useState<Set<Field>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  function mark(field: Field) { setDirty(previous => new Set([...previous, field])); }
  function select(item: CoreEmployee) {
    setSelected(item); setDepartment(item.departamento || ""); setAdmission(item.data_admissao?.slice(0, 10) || "");
    setHours(item.carga_horaria === null ? "" : String(item.carga_horaria)); setWorkdays(item.dias_trabalhados || []);
    setDirty(new Set()); setError(""); setNotice("");
  }
  async function search(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(""); setNotice(""); setSelected(null); setItems([]); setMore(false); setSearched(false); setBusy(true);
    try {
      const result = await auth.employee(client => client.search(tenantId, term.trim()));
      setItems(result.items); setMore(result.hasMore); setSearched(true);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Consulta indisponível."); }
    finally { setBusy(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!selected || busy || !dirty.size) return;
    setError(""); setNotice("");
    const patch: CoreEmployeePatch = {};
    const expected: CoreEmployeePatch = {};
    if (dirty.has("departamento")) { patch.departamento = department.trim() || null; expected.departamento = selected.departamento; }
    if (dirty.has("data_admissao")) { patch.data_admissao = admission || null; expected.data_admissao = selected.data_admissao?.slice(0, 10) || null; }
    if (dirty.has("dias_trabalhados")) { patch.dias_trabalhados = workdays; expected.dias_trabalhados = selected.dias_trabalhados; }
    if (dirty.has("carga_horaria")) {
      const value = hours === "" ? null : Number(hours);
      if (value !== null && (!Number.isInteger(value) || value < 1 || value > 80)) { setError("Informe carga horária inteira entre 1 e 80."); return; }
      patch.carga_horaria = value;
      expected.carga_horaria = selected.carga_horaria === null ? null : Number(selected.carga_horaria);
    }
    setBusy(true);
    try {
      const updated = await auth.employee(client => client.update(tenantId, selected.id, patch, expected));
      setItems(previous => previous.map(item => item.id === updated.id ? updated : item));
      select(updated); setNotice("Dados atualizados pela API.");
    } catch (caught) {
      // Re-fetch before another edit, including when the server outcome is uncertain.
      setSelected(null); setItems([]); setSearched(false);
      setError(caught instanceof Error ? caught.message : "Atualização indisponível; consulte novamente.");
    } finally { setBusy(false); }
  }
  return <main className="mx-auto max-w-3xl space-y-5 p-6 text-foreground">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">Funcionários — DEV</h1><p className="text-sm text-muted-foreground">Consulta e edição administrativa de dados organizacionais.</p></div><Button variant="outline" asChild><Link to="/">Início</Link></Button></header>
    <p className="text-sm text-muted-foreground">Cadastro, acesso, senha, cargos e arquivamento ainda não estão disponíveis neste fluxo.</p>
    {error && <p role="alert" className="rounded border border-destructive p-3 text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded border p-3">{notice}</p>}
    <form className="flex gap-2" onSubmit={event => void search(event)}><Input aria-label="Nome do funcionário" value={term} onChange={event => setTerm(event.target.value)} minLength={2} maxLength={80} disabled={busy} placeholder="Pesquisar por nome" required /><Button disabled={busy}>Buscar</Button></form>
    {searched && !items.length && <p>Nenhum funcionário acessível encontrado.</p>}
    {more && <p className="text-sm">Há mais resultados; refine a pesquisa.</p>}
    <div className="space-y-2">{items.map(item => <button key={item.id} type="button" disabled={busy} className="block w-full rounded border p-3 text-left hover:bg-muted" onClick={() => select(item)}><strong>{item.nome}</strong> · {item.cargo} · {item.ativo ? "ativo" : "inativo"}</button>)}</div>
    {selected && <form className="space-y-3 rounded border p-4" onSubmit={event => void save(event)}><h2 className="text-lg font-bold">{selected.nome}</h2>
      <label className="block">Departamento<Input value={department} maxLength={120} disabled={busy} onChange={event => { setDepartment(event.target.value); mark("departamento"); }} /></label>
      <label className="block">Data de admissão<Input type="date" value={admission} disabled={busy} onChange={event => { setAdmission(event.target.value); mark("data_admissao"); }} /></label>
      <label className="block">Carga horária semanal<Input type="number" min="1" max="80" step="1" value={hours} disabled={busy} onChange={event => { setHours(event.target.value); mark("carga_horaria"); }} /></label>
      <fieldset disabled={busy} className="space-y-2"><legend>Dias trabalhados</legend><div className="flex flex-wrap gap-3">{days.map(([day, label]) => <label key={day}><input type="checkbox" checked={workdays.includes(day)} onChange={event => { setWorkdays(previous => event.target.checked ? [...previous, day] : previous.filter(value => value !== day)); mark("dias_trabalhados"); }} /> {label}</label>)}</div></fieldset>
      {workdays.some(day => !days.some(([key]) => key === day)) && <p role="alert" className="text-sm text-destructive">Os dias existentes precisam de revisão antes de alterar este campo.</p>}
      <Button disabled={busy || !dirty.size || (dirty.has("dias_trabalhados") && workdays.some(day => !days.some(([key]) => key === day)))}>Salvar dados</Button>
    </form>}
  </main>;
}

export default function CoreEmployeeAdmin() {
  const auth = useCoreAuth();
  if (auth.state.phase === "signed_out") return <Navigate to="/login" replace />;
  if (auth.state.phase === "challenge") return <Navigate to="/mfa" replace />;
  const tenantId = auth.state.context?.securityContext.tenantId;
  if (typeof tenantId !== "string" || !uuid.test(tenantId)) return <main role="alert">Empresa indisponível. Acesso bloqueado.</main>;
  return <EmployeeContent key={auth.state.cacheScope} tenantId={tenantId} />;
}
