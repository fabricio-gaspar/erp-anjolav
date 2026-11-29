import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useConfiguracoesGerais } from "@/hooks/useConfiguracoesGerais";
import { useIsAdmin } from "@/hooks/usePermissoesUsuario";
import { readClosingTime } from "@/lib/overviewAlerts";

export function ConfiguracoesCaixa() {
  const { configuracao, error, isLoading, saveConfiguracao } = useConfiguracoesGerais();
  const admin = useIsAdmin();
  const { activeTenant } = useAuth();
  const tenantId = activeTenant?.id;
  const [draft, setDraft] = useState<{ tenantId: string | undefined; time: string } | null>(null);
  const updateTime = (time: string) => setDraft({ tenantId, time });
  const saved = readClosingTime(configuracao?.caixa_horario_fechamento) ?? "";
  const time = draft?.tenantId === tenantId ? draft?.time ?? saved : saved;

  if (isLoading || admin.isLoading) return <p role="status">Consultando configuração do caixa…</p>;
  if (error || admin.isError) return <p role="alert">Não foi possível carregar a configuração do caixa.</p>;
  const disabled = !tenantId || admin.data !== true || saveConfiguracao.isPending;

  return (
    <form className="max-w-md space-y-4" onSubmit={(event) => {
      event.preventDefault();
      if (disabled || time === saved || (time !== "" && !readClosingTime(time))) return;
      saveConfiguracao.mutate({ caixa_horario_fechamento: time || null }, { onSuccess: () => setDraft(null) });
    }}>
      <h2 className="font-semibold">Lembrete de fechamento do caixa</h2>
      <div className="space-y-2">
        <Label htmlFor="cash-closing-time">Horário previsto de fechamento</Label>
        <Input id="cash-closing-time" type="time" value={time} onChange={(event) => updateTime(event.target.value)} disabled={disabled} />
        <p className="text-sm text-muted-foreground">
          Horário de São Paulo. A Visão Geral sinaliza o atraso quando o caixa continua aberto após esse horário.
          Deixe o campo vazio para desativar o lembrete.
        </p>
      </div>
      <div className="cash-actions"><Button type="submit" disabled={disabled || time === saved}>Salvar horário</Button>
      {time && <Button type="button" variant="ghost" disabled={disabled} onClick={() => updateTime("")}>Limpar horário</Button>}</div>
    </form>
  );
}
