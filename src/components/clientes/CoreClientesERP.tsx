import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { getPdvReturnNavigation } from "@/lib/pdvNavigation";
import { corePdvEnabled } from "@/dev/coreDevMode";
import { CoreDevBrand } from "@/dev/CoreDevBrand";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { useOptionalCoreAuth } from "@/dev/CoreAuthProvider";
import { ClienteDadosBasicos } from "@/components/clientes/ClienteDadosBasicos";
import { ClienteEndereco } from "@/components/clientes/ClienteEndereco";
import { ClienteDirectorySearch } from "@/components/clientes/ClienteDirectorySearch";
import { usePdvCustomerOnlineSearch } from "@/hooks/usePdvCustomerOnlineSearch";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { BrasilApiCnpjResponse } from "@/services/apiServices";
import "@/styles/pdv-client-registration.css";

type View = "lista" | "dados" | "endereco";

/** Uses the ERP's existing identity and address forms, with the core API hooks. */
export default function CoreClientesERP() {
  const auth = useAuth();
  const { state } = useLocation();
  const core = useOptionalCoreAuth();
  const { activeArea } = useWorkspace();
  const [view, setView] = useState<View>("lista");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [cnpjData, setCnpjData] = useState<BrasilApiCnpjResponse | null>(null);
  const [input, setInput] = useState("");
  const [term, setTerm] = useState("");
  const area = activeArea === "industrial" ? "industrial" : "residencial";
  const back = getPdvReturnNavigation(corePdvEnabled() ? state : null, area);
  const tenantId = auth.activeTenant?.id;
  const employeeId = auth.funcionario?.id;
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(input.trim()), 120);
    return () => window.clearTimeout(timer);
  }, [input]);
  const query = usePdvCustomerOnlineSearch({
    actorId: employeeId, tenantId, area, term, cacheScope: auth.cacheScope, staleTimeMs: 0, gcTimeMs: 0,
    enabled: auth.authenticated && view === "lista" && !!term && term === input.trim(),
    search: async (scope, signal) => {
      if (!core) throw new Error("Sessão indisponível.");
      return (await core.directory(scope, signal)).items;
    },
  });
  if (!auth.authenticated || !core || !tenantId || !auth.cacheScope || !employeeId || activeArea === "central") {
    return <main role="alert">Sessão, empresa ou operação indisponível.</main>;
  }
  const waiting = !!input.trim() && (input.trim() !== term || query.isFetching);
  const rows = !waiting && !query.isError && term === input.trim() ? query.data ?? [] : [];
  function open(id: string | null) { setCustomerId(id); setCnpjData(null); setView("dados"); }
  return <main className="mx-auto max-w-6xl space-y-5 p-6 text-foreground">
    <CoreDevBrand />
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div><p className="text-xs font-semibold uppercase text-muted-foreground">Cadastro de clientes</p><h1 className="text-2xl font-bold">Clientes {area === "industrial" ? "industriais" : "domésticos"}</h1></div>
      <div className="flex flex-wrap gap-2"><Button asChild variant="outline"><Link to={back.to}>{back.label}</Link></Button><Button variant="outline" onClick={() => setView("lista")}>Lista</Button><Button onClick={() => open(null)}>Novo cliente</Button><Button variant="outline" onClick={() => void auth.signOut()}>Sair</Button></div>
    </header>
    {view === "lista" && <section className="space-y-4 rounded-lg border bg-card p-4">
      <ClienteDirectorySearch value={input} onValueChange={setInput} />
      {!input.trim() ? <p>Digite para pesquisar clientes ativos.</p> : waiting ? <p role="status">Pesquisando…</p> : query.isError ? <p role="alert">Não foi possível consultar clientes nesta empresa e operação.</p> : rows.length === 0 ? <p>Nenhum cliente encontrado.</p> :
        <Table><TableHeader><TableRow><TableHead>Nome / razão social</TableHead><TableHead>CPF/CNPJ</TableHead><TableHead>Telefone</TableHead><TableHead>Ação</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map(item => <TableRow key={item.id}><TableCell>{item.razao_social}</TableCell><TableCell>{item.cpf_cnpj || "—"}</TableCell><TableCell>{item.telefone || "—"}</TableCell><TableCell><Button variant="outline" size="sm" onClick={() => open(item.id)}>Abrir</Button></TableCell></TableRow>)}</TableBody></Table>}
    </section>}
    {view !== "lista" && <div className="flex gap-2"><Button variant={view === "dados" ? "default" : "outline"} onClick={() => setView("dados")}>Dados</Button><Button variant={view === "endereco" ? "default" : "outline"} disabled={!customerId} onClick={() => setView("endereco")}>Endereços</Button></div>}
    {view === "dados" && <ClienteDadosBasicos key={customerId ?? "novo"} clienteId={customerId} onClienteSaved={setCustomerId} onNext={() => setView("endereco")} onSaved={id => { setCustomerId(id); setView("lista"); }} onOpenExistingClient={id => open(id)} onCnpjDataLoaded={setCnpjData} />}
    {view === "endereco" && customerId && <ClienteEndereco key={customerId} clienteId={customerId} cnpjData={cnpjData} onNext={() => setView("lista")} onSave={() => setView("lista")} />}
  </main>;
}
