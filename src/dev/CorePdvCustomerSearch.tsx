import { CoreDevBrand } from "./CoreDevBrand";
import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Link, Navigate } from "react-router-dom";
import { coreAdminActivationEnabled } from "./coreDevMode";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PdvCustomerSearchField } from "@/components/caixa/PdvCustomerSearchField";
import { PdvCustomerResultRows } from "@/components/caixa/PdvCustomerResultRows";
import { usePdvCustomerOnlineSearch } from "@/hooks/usePdvCustomerOnlineSearch";
import type { CustomerSearchArea } from "@/lib/coreCustomerClient";
import { useCoreAuth } from "./CoreAuthProvider";
import "@/styles/pdv-layout.css";
import "@/styles/pdv-cashier.css";

function SearchContent({ actorId, tenantId }: { actorId: string; tenantId: string }) {
  const auth = useCoreAuth();
  const [area, setArea] = useState<CustomerSearchArea>("residencial");
  const [input, setInput] = useState("");
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [term, setTerm] = useState("");
  const trimmed = input.trim();
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(trimmed), 120);
    return () => window.clearTimeout(timer);
  }, [trimmed]);
  const query = usePdvCustomerOnlineSearch({
    actorId, tenantId, area, term,
    enabled: Boolean(trimmed && trimmed === term),
    staleTimeMs: 0,
    search: async (params, signal) => (await auth.search(params, signal)).items,
  });
  const loading = Boolean(trimmed) && (trimmed !== term || query.isFetching);
  const clients = trimmed && trimmed === term ? query.data ?? [] : [];
  return <main className="pdv-app-shell mx-auto max-w-2xl space-y-5 p-6 text-foreground">
    <CoreDevBrand />
    <h1 className="text-2xl font-bold">Busca de clientes do PDV</h1>
    <p className="text-sm text-muted-foreground">Consulta em DEV, somente leitura. A seleção e as demais operações do caixa ainda não estão disponíveis.</p>
    <label className="block text-sm font-medium">Operação
      <select className="ml-3 rounded border bg-background p-2" value={area} onChange={(event) => setArea(event.target.value as CustomerSearchArea)}>
        <option value="residencial">Residencial</option><option value="industrial">Industrial</option>
      </select>
    </label>
    <section className="pdv-customer-card" aria-labelledby="pdv-client-title">
      <h2 id="pdv-client-title" className="mb-3 font-semibold">Cliente</h2>
      <div className="pdv-customer-search">
        <Search className="h-4 w-4" aria-hidden="true" />
        <PdvCustomerSearchField value={input} onValueChange={setInput} />
        <div className="pdv-customer-result-list">
          {!trimmed ? <p className="p-3 text-center text-sm text-muted-foreground">Digite a primeira letra para buscar um cliente.</p>
            : query.isPaused ? <p className="p-3 text-center text-sm text-muted-foreground">Sem conexão. A busca pela API precisa de rede.</p>
            : loading ? <p className="p-3 text-center text-sm text-muted-foreground">Carregando clientes…</p>
            : query.isError ? <div className="space-y-2 p-3 text-center text-sm text-destructive"><p>Não foi possível carregar os clientes.</p><Button type="button" size="sm" variant="outline" onClick={() => void query.refetch()}>Tentar novamente</Button></div>
            : !clients.length ? <p className="p-3 text-center text-sm text-muted-foreground">Cliente não encontrado nesta operação.</p>
            : <PdvCustomerResultRows clients={clients} />}
        </div>
      </div>
    </section>
    <div className="flex flex-wrap gap-2 pt-20">
      <Button asChild variant="outline"><Link to="/dev/inicio">Voltar ao início</Link></Button>
      {coreAdminActivationEnabled() && auth.state.context?.securityContext.isAdmin === true && <Button asChild variant="outline"><Link to="/admin/ativacoes">Ativar conta</Link></Button>}
      <Button variant="outline" disabled={auth.busy} onClick={async () => {
        setLogoutError(null);
        try { await auth.logout(); } catch { setLogoutError("Não foi possível confirmar o encerramento no servidor."); }
      }}>Sair</Button>
    </div>
    {logoutError && <p role="alert" className="text-sm text-destructive">{logoutError}</p>}
  </main>;
}

export default function CorePdvCustomerSearch() {
  const auth = useCoreAuth();
  // This cache lives only for this mounted read-only page and is never persisted.
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }));
  if (auth.state.phase === "signed_out") return <Navigate to="/login" replace />;
  if (auth.state.phase === "challenge") return <Navigate to="/mfa" replace />;
  const actorId = auth.state.context?.profile.id;
  const tenantId = auth.state.context?.securityContext.tenantId;
  if (typeof actorId !== "string" || typeof tenantId !== "string") return <main className="p-6" role="alert">Contexto de usuário ou empresa indisponível. Pesquisa bloqueada.</main>;
  return <QueryClientProvider client={client}><SearchContent actorId={actorId} tenantId={tenantId} /></QueryClientProvider>;
}
