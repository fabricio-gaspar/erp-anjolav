import { CoreDevBrand } from "./CoreDevBrand";
// The directory uses its own endpoint, which checks the clientes module.
import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Link, Navigate, useLocation } from "react-router-dom";
import { ClienteDirectorySearch } from "@/components/clientes/ClienteDirectorySearch";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePdvCustomerOnlineSearch } from "@/hooks/usePdvCustomerOnlineSearch";
import { getPdvReturnNavigation } from "@/lib/pdvNavigation";
import type { CustomerSearchArea } from "@/lib/coreCustomerClient";
import { useCoreAuth } from "./CoreAuthProvider";
import { coreFilesEnabled, corePdvEnabled } from "./coreDevMode";

function Directory({ area, employeeId, tenantId, scope }: { area: CustomerSearchArea; employeeId: string; tenantId: string; scope: string }) {
  const auth = useCoreAuth();
  const { state } = useLocation();
  const back = getPdvReturnNavigation(corePdvEnabled() ? state : null, area);
  const [input, setInput] = useState("");
  const [term, setTerm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const trimmed = input.trim();
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(trimmed), 120);
    return () => window.clearTimeout(timer);
  }, [trimmed]);
  const query = usePdvCustomerOnlineSearch({
    actorId: employeeId, tenantId, area, term, cacheScope: scope, staleTimeMs: 0, gcTimeMs: 0,
    enabled: Boolean(trimmed && trimmed === term),
    search: async (params, signal) => (await auth.directory(params, signal)).items,
  });
  const waiting = Boolean(trimmed) && (trimmed !== term || query.isFetching);
  const rows = trimmed && trimmed === term && !waiting && !query.isError ? query.data ?? [] : [];
  return <main className="mx-auto max-w-6xl space-y-5 p-6 text-foreground">
    <CoreDevBrand />
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div><p className="text-xs font-semibold uppercase text-muted-foreground">Consulta de clientes</p><h1 className="text-2xl font-bold">Clientes {area === "industrial" ? "Industrial" : "Doméstico"}</h1></div>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline"><Link to={back.to}>{back.label}</Link></Button>
        <Button asChild variant={area === "residencial" ? "default" : "outline"}><Link to="/pdv/domestico/clientes">Doméstico</Link></Button>
        <Button asChild variant={area === "industrial" ? "default" : "outline"}><Link to="/pdv/industrial/clientes">Industrial</Link></Button>
        {coreFilesEnabled() && <Button asChild variant="outline"><Link to="/dev/anexos">Anexos de pedido</Link></Button>}
        <Button variant="outline" disabled={auth.busy} onClick={async () => { try { await auth.logout(); } catch { setError("Não foi possível confirmar o encerramento da sessão."); } }}>Sair</Button>
      </div>
    </header>
    <p className="text-sm text-muted-foreground">Pesquisa de clientes ativos, somente leitura. Até 20 resultados; não há listagem completa ou edição nesta tela.</p>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <section className="rounded-lg border bg-card p-4 space-y-4">
      <ClienteDirectorySearch value={input} onValueChange={setInput} />
      {!trimmed ? <p className="text-sm text-muted-foreground">Digite para buscar clientes.</p>
        : query.isPaused ? <p role="status" className="text-sm text-muted-foreground">Sem conexão. Reconecte para consultar clientes.</p>
        : waiting ? <p role="status" className="text-sm text-muted-foreground">Carregando clientes…</p>
        : query.isError ? <div role="alert" className="space-y-2 text-sm text-destructive"><p>Não foi possível consultar os clientes ou você não tem acesso a esta operação.</p><Button variant="outline" size="sm" onClick={() => void query.refetch()}>Tentar novamente</Button></div>
        : rows.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum cliente encontrado.</p>
        : <Table><TableHeader><TableRow>
          <TableHead>Nome / Razão social</TableHead><TableHead>CPF/CNPJ</TableHead><TableHead>Telefone</TableHead><TableHead>E-mail</TableHead>
        </TableRow></TableHeader><TableBody>{rows.map((customer) => <TableRow key={customer.id}>
          <TableCell><span className="font-semibold">{customer.razao_social}</span>{customer.nome_fantasia && <span className="block text-xs text-muted-foreground">{customer.nome_fantasia}</span>}</TableCell>
          <TableCell>{customer.cpf_cnpj || "—"}</TableCell><TableCell>{customer.telefone || "—"}</TableCell><TableCell>{customer.email || "—"}</TableCell>
        </TableRow>)}</TableBody></Table>}
    </section>
  </main>;
}

export default function CoreCustomerDirectory({ area }: { area: CustomerSearchArea }) {
  const auth = useCoreAuth();
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }));
  if (auth.state.phase === "signed_out") return <Navigate to="/login" replace />;
  if (auth.state.phase === "challenge") return <Navigate to="/mfa" replace />;
  const employeeId = auth.state.context?.profile.id;
  const tenantId = auth.state.context?.securityContext.tenantId;
  const scope = auth.state.cacheScope;
  if (typeof employeeId !== "string" || typeof tenantId !== "string" || !scope || !auth.state.expiresAt || Date.now() >= auth.state.expiresAt) {
    return <main role="alert" className="p-6">Sessão ou contexto de empresa indisponível. Consulta bloqueada.</main>;
  }
  return <QueryClientProvider client={client}><Directory area={area} employeeId={employeeId} tenantId={tenantId} scope={scope} /></QueryClientProvider>;
}
