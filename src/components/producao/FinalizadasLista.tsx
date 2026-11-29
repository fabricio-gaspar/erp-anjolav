import { useState } from "react";
import { addDays, format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CheckCircle, Calendar, Truck } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import type { OrdemServico } from "@/hooks/useOrdensServico";
import { useFilteredOrdensServico } from "@/hooks/useFilteredOrdensServico";

export function FinalizadasLista() {
  const [tab, setTab] = useState("aguardando");
  const [data, setData] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const day = parseISO(data);
  const window = Number.isFinite(day.getTime())
    ? { start: day.toISOString(), end: addDays(day, 1).toISOString() }
    : undefined;
  const ready = useFilteredOrdensServico(tab === "aguardando", { stage: "expedition" });
  const delivered = useFilteredOrdensServico(tab === "finalizadas" && Boolean(window), { stage: "delivered", deliveredWindow: window });

  return (
    <Tabs value={tab} onValueChange={setTab} className="w-full">
      <TabsList className="page-tabs-list">
        <TabsTrigger value="aguardando">
          <Truck className="w-3.5 h-3.5 mr-1" />
          Aguardando entrega{ready.data && ` (${ready.data.length})`}
        </TabsTrigger>
        <TabsTrigger value="finalizadas">
          <CheckCircle className="w-3.5 h-3.5 mr-1" />
          Finalizadas{delivered.data && ` (${delivered.data.length})`}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="aguardando" className="mt-3">
        <ListaSimples lista={ready.data ?? []} loading={ready.isLoading} failed={ready.isError} vazio="Nenhum ROL aguardando entrega" />
      </TabsContent>

      <TabsContent value="finalizadas" className="mt-3 space-y-3">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-muted-foreground" />
          <Input
            type="date"
            value={data}
            onChange={(e) => setData(e.target.value)}
            className="h-8 w-auto"
            aria-label="Data da entrega"
          />
        </div>
        {window ? <ListaSimples lista={delivered.data ?? []} loading={delivered.isLoading} failed={delivered.isError} vazio="Nenhum ROL finalizado nesta data" />
          : <p className="text-sm text-muted-foreground">Informe a data da entrega.</p>}
      </TabsContent>
    </Tabs>
  );
}

function ListaSimples({
  lista,
  vazio,
  loading,
  failed,
}: {
  lista: OrdemServico[];
  vazio: string;
  loading: boolean;
  failed: boolean;
}) {
  if (loading) return <p role="status" className="py-6 text-center text-sm text-muted-foreground">Consultando ROLs…</p>;
  if (failed) return <p role="alert" className="py-6 text-center text-sm text-destructive">Não foi possível consultar os ROLs.</p>;
  if (lista.length === 0) {
    return <p className="text-sm text-muted-foreground py-6 text-center">{vazio}</p>;
  }
  return (
    <div className="border rounded-lg divide-y">
      {lista.map((os) => (
        <div key={os.id} className="flex items-center justify-between p-3 hover:bg-muted/30">
          <div>
            <p className="text-sm font-mono text-primary">{os.numero}</p>
            <p className="text-sm font-medium">{os.cliente?.razao_social || "—"}</p>
          </div>
          <div className="text-right text-xs text-muted-foreground">
            {os.data_entrega
              ? format(new Date(os.data_entrega), "dd/MM HH:mm", { locale: ptBR })
              : format(new Date(os.updated_at), "dd/MM HH:mm", { locale: ptBR })}
          </div>
        </div>
      ))}
    </div>
  );
}
