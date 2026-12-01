import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { SupplierPage, SupplierScope } from '@/lib/coreSupplierDirectoryClient';

type Search = (input: SupplierScope & { term: string; page: number }, signal: AbortSignal) => Promise<SupplierPage>;
type Props = { scope: SupplierScope; sessionKey: string; search: Search };

// Remount on every identity/scope change so data from a previous session cannot flash.
export default function CoreSupplierDirectory(props: Props) {
  return <Directory key={`${props.sessionKey}:${props.scope.tenantId}:${props.scope.area}`} {...props} />;
}
function Directory({ scope, search }: Props) {
  const { tenantId, area } = scope;
  const [input, setInput] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [state, setState] = useState<{ loading: boolean; result: SupplierPage | null; error: boolean }>({ loading: true, result: null, error: false });
  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true, result: null, error: false });
    search({ tenantId, area, term, page }, controller.signal).then(result => {
      if (!controller.signal.aborted) setState({ loading: false, result, error: false });
    }).catch(() => { if (!controller.signal.aborted) setState({ loading: false, result: null, error: true }); });
    return () => controller.abort();
  }, [tenantId, area, term, page, refresh, search]);
  function submit(event: FormEvent) { event.preventDefault(); setPage(1); setTerm(input.trim()); setRefresh(n => n + 1); }
  return <section aria-label="Consulta de fornecedores" className="space-y-4">
    <div><h1 className="text-xl font-semibold">Fornecedores</h1><p className="text-sm text-muted-foreground">Consulta de fornecedores da empresa ativa.</p></div>
    <form className="flex gap-2" onSubmit={submit}><Input aria-label="Buscar fornecedor por nome" maxLength={80} value={input} onChange={e => setInput(e.target.value)} placeholder="Nome do fornecedor" /><Button type="submit">Buscar</Button></form>
    {state.loading ? <p role="status">Carregando fornecedores…</p> : state.error ? <div role="alert"><p>Não foi possível consultar fornecedores nesta empresa e área.</p><Button variant="outline" onClick={() => setRefresh(n => n + 1)}>Tentar novamente</Button></div> : !state.result?.items.length ? <p>Nenhum fornecedor encontrado.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>Nome</th><th>Categoria</th><th>Telefone</th><th>E-mail</th><th>Situação</th></tr></thead><tbody>{state.result.items.map(item => <tr key={item.id}><td>{item.nome}</td><td>{item.categoria || '—'}</td><td>{item.telefone || '—'}</td><td>{item.email || '—'}</td><td>{item.ativo ? 'Ativo' : 'Arquivado'}</td></tr>)}</tbody></table></div>}
    <nav aria-label="Paginação de fornecedores" className="flex items-center gap-2"><Button variant="outline" disabled={page === 1 || state.loading} onClick={() => setPage(n => n - 1)}>Anterior</Button><span>Página {page}</span><Button variant="outline" disabled={state.loading || !state.result?.hasNext || page >= 400} onClick={() => setPage(n => n + 1)}>Próxima</Button></nav>
  </section>;
}
