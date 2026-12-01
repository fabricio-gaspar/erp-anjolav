import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { PdvCustomerCreditSummary, PdvPaymentSummary } from "@/hooks/usePdvPayments";
import type { CustomerSearchArea } from "@/lib/coreCustomerClient";
import { useCoreAuth } from "./CoreAuthProvider";

type Scope = { tenantId: string; area: CustomerSearchArea };
type Result<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };
const currency = (value: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
const date = (value: string) => new Date(value).toLocaleString("pt-BR");

// Discard responses from a previous selection, session or refresh.
function useFinancialRead<T>(load: () => Promise<T>, tenantId: string, area: CustomerSearchArea, id: string, cacheScope: string | undefined) {
  const loadRef = useRef(load); loadRef.current = load;
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Result<T>>({ status: "loading" });
  useEffect(() => {
    let active = true;
    setResult({ status: "loading" });
    void loadRef.current().then(
      data => { if (active) setResult({ status: "ready", data }); },
      error => { if (active) setResult({ status: "error", message: error instanceof Error ? error.message : "Consulta indisponível." }); },
    );
    return () => { active = false; };
  }, [tenantId, area, id, cacheScope, revision]);
  return { result, refresh: () => setRevision(value => value + 1) };
}

function Status<T>({ result, refresh }: { result: Result<T>; refresh: () => void }) {
  return <>
    {result.status === "loading" && <p role="status">Consultando…</p>}
    {result.status === "error" && <p role="alert">Não foi possível consultar: {result.message}</p>}
    <Button type="button" size="sm" variant="outline" disabled={result.status === "loading"} onClick={refresh}>Atualizar consulta</Button>
  </>;
}

export function CorePdvPaymentsRead({ tenantId, area, orderId }: Scope & { orderId: string }) {
  const auth = useCoreAuth();
  const { result, refresh } = useFinancialRead<PdvPaymentSummary[]>(
    () => auth.pdv(client => client.listPayments({ tenantId, area }, orderId)),
    tenantId, area, orderId, auth.state.cacheScope,
  );
  return <section className="space-y-2 rounded border p-3" aria-label="Pagamentos do ROL">
    <h4 className="font-bold">Pagamentos do ROL</h4>
    {result.status === "ready" && (result.data.length === 0 ? <p>Nenhum pagamento encontrado.</p> :
      <ul className="space-y-1">{result.data.map(payment => <li key={payment.id}>
        {date(payment.created_at)} · {payment.metodo} · {payment.momento} · {payment.status} · {currency(payment.valor)}
      </li>)}</ul>)}
    <Status result={result} refresh={refresh} />
  </section>;
}

export function CorePdvCreditRead({ tenantId, area, clientId }: Scope & { clientId: string }) {
  const auth = useCoreAuth();
  const { result, refresh } = useFinancialRead<PdvCustomerCreditSummary>(
    () => auth.pdv(client => client.customerCreditSummary({ tenantId, area }, clientId)),
    tenantId, area, clientId, auth.state.cacheScope,
  );
  return <section className="space-y-2 rounded border p-3" aria-label="Crédito do cliente">
    <h3 className="font-bold">Crédito do cliente</h3>
    {result.status === "ready" && <>
      <p>Saldo: {currency(result.data.saldo)}</p>
      {result.data.lancamentos.length === 0 ? <p>Nenhum lançamento encontrado.</p> : <>
        <p className="text-sm text-muted-foreground">Últimos 20 lançamentos</p>
        <ul className="space-y-1">{result.data.lancamentos.map(entry => <li key={entry.id}>
          {date(entry.criadoEm)} · {entry.tipo} · {currency(entry.valor)} · saldo {currency(entry.saldoApos)} · {entry.descricao}
        </li>)}</ul>
      </>}
    </>}
    <Status result={result} refresh={refresh} />
  </section>;
}
