import { useQuery } from "@tanstack/react-query";
import { AlertCircle, CircleDollarSign, Loader2, RefreshCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { formatNumberToCurrency } from "@/lib/currencyUtils";

const paymentDate = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

interface ReconciliationProps {
  area: "central" | "residencial" | "industrial";
  inicio: string;
  fim: string;
}

export function ConciliacaoFinanceiraContent({ area, inicio, fim }: ReconciliationProps) {
  const { activeTenant, session } = useAuth();
  const query = useQuery({
    queryKey: ["financeiro", "conciliacao", session?.user.id, activeTenant?.id, area, inicio, fim],
    enabled: Boolean(session?.user.id && activeTenant?.id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("consultar_conciliacao_pdv", {
        _area: area,
        _inicio: inicio,
        _fim: fim,
      });
      if (error) throw error;
      return data;
    },
  });

  if (query.isPending) {
    return (
      <div className="flex min-h-40 items-center justify-center" role="status">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
        <span className="sr-only">Carregando conciliação financeira</span>
      </div>
    );
  }

  if (query.error) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertTitle>Não foi possível consultar a conciliação</AlertTitle>
        <AlertDescription className="mt-2 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span>{"code" in query.error && query.error.code === "42501"
            ? "Seu perfil não tem acesso à conciliação desta operação."
            : "Confira a conexão e tente carregar os dados novamente."}</span>
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            <RefreshCw className="mr-2 h-4 w-4" /> Tentar novamente
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const payments = query.data ?? [];

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
        <div>
          <h2 className="font-bold">Conciliação entre PDV e caixa</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Compare pagamentos do período com as entradas e os estornos vinculados no caixa.
          </p>
        </div>
        <Badge variant="outline">{payments.length} divergência(s)</Badge>
      </div>
      {payments.length === 0 ? (
        <div className="flex min-h-40 flex-col items-center justify-center px-6 text-center">
          <CircleDollarSign className="mb-3 h-8 w-8 text-success/60" />
          <p className="font-semibold">Nenhuma divergência encontrada no período</p>
        </div>
      ) : (
        <div className="divide-y">
          {payments.map((payment) => (
            <article key={payment.id} className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-bold">ROL {payment.rol}</p>
                  <Badge variant="outline">{payment.metodo.replace(/_/g, " ")}</Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {payment.cliente} · {paymentDate.format(new Date(payment.data_pagamento))}
                </p>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-muted-foreground">Valor esperado</dt>
                  <dd className="font-semibold">R$ {formatNumberToCurrency(payment.valor_esperado)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Registrado no caixa</dt>
                  <dd className="font-semibold">R$ {formatNumberToCurrency(payment.valor_caixa)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Faltante ou excedente</dt>
                  <dd className="font-semibold text-amber-700">
                    {payment.diferenca > 0 ? "Faltam" : "Sobram"} R$ {formatNumberToCurrency(Math.abs(payment.diferenca))}
                  </dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
      )}
    </Card>
  );
}
