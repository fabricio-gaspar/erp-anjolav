import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { CustomerSearchArea } from "@/lib/coreCustomerClient";
import type { createCorePdvClient } from "@/lib/corePdvClient";
import { useCoreAuth } from "./CoreAuthProvider";

type Capacity = Awaited<ReturnType<ReturnType<typeof createCorePdvClient>["capacity"]>>;
type State = { status: "loading" } | { status: "error" } | { status: "ready"; capacity: Capacity };
const number = (value: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 }).format(value);

export function CorePdvCapacity({ tenantId, area, deliveryDate }: { tenantId: string; area: CustomerSearchArea; deliveryDate: string }) {
  const auth = useCoreAuth();
  const loadRef = useRef(() => auth.pdv(client => client.capacity({ tenantId, area }, deliveryDate)));
  loadRef.current = () => auth.pdv(client => client.capacity({ tenantId, area }, deliveryDate));
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    void loadRef.current().then(
      capacity => { if (active) setState({ status: "ready", capacity }); },
      () => { if (active) setState({ status: "error" }); },
    );
    return () => { active = false; };
    // auth.pdv is recreated on render; the parent remounts on session changes.
  }, [tenantId, area, deliveryDate, revision]);
  return <section className="space-y-2 rounded border p-3" aria-label="Capacidade da data">
    <h3 className="font-bold">Capacidade da data</h3>
    {state.status === "loading" && <p role="status">Consultando capacidade…</p>}
    {state.status === "error" && <p role="alert">Não foi possível consultar a capacidade. Tente atualizar.</p>}
    {state.status === "ready" && (state.capacity.configured ? <p>
      Agendado: {number(state.capacity.reserved)} / {number(state.capacity.limit!)} · disponível: {number(state.capacity.available!)} peças/carga.
    </p> : <p>Não há limite ativo para esta data.</p>)}
    <p className="text-sm text-muted-foreground">Consulta momentânea; a capacidade é validada novamente pelo servidor ao lançar o ROL.</p>
    <Button type="button" variant="outline" size="sm" disabled={state.status === "loading"} onClick={() => setRevision(value => value + 1)}>Atualizar capacidade</Button>
  </section>;
}
