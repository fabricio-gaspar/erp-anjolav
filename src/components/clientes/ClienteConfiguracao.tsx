import { BILLING_REPORT_LABELS, type BillingReportModel as TipoRelatorio } from "@/lib/billingReport";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Check, Copy, Clock, Loader2, FileText, Table2, Grid } from "lucide-react";
import { useConfiguracaoCliente } from "@/hooks/useClientes";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { gerarAgendamentosDoCliente, Frequencia } from "@/lib/agendamentoUtils";
import { generatePortalAccessCode } from "@/lib/portalCode";
import { useAgendamentosRecorrentes } from "@/hooks/useAgendamentosRecorrentes";
import { usePermissaoModulo } from "@/hooks/usePermissoesUsuario";
import { Switch } from "@/components/ui/switch";

interface ClienteConfiguracaoProps {
  clienteId: string | null;
  onSave: () => void;
}

const diasSemana = [
  { key: "seg", label: "Seg" },
  { key: "ter", label: "Ter" },
  { key: "qua", label: "Qua" },
  { key: "qui", label: "Qui" },
  { key: "sex", label: "Sex" },
  { key: "sab", label: "Sáb" },
  { key: "dom", label: "Dom" },
];

// Mini-preview components for each report type
const PreviewDetalhado = () => (
  <div className="mt-2 border rounded p-2 bg-white text-[6px] leading-tight" style={{ fontFamily: "Arial, sans-serif" }}>
    <div className="flex" style={{ background: "#4472C4", color: "#fff", padding: "2px 3px", fontSize: "6px", fontWeight: "bold" }}>
      <span className="flex-1 text-center">RELATÓRIO DE HIGIENIZAÇÃO</span>
    </div>
    <table className="w-full border-collapse mt-0.5" style={{ fontSize: "5px" }}>
      <thead>
        <tr>
          <th style={{ background: "#4472C4", color: "#fff", border: "0.5px solid #999", padding: "1px", fontSize: "4px" }}>ITEM</th>
          <th style={{ background: "#4472C4", color: "#fff", border: "0.5px solid #999", padding: "1px", fontSize: "4px" }}>DESCRIÇÃO</th>
          <th style={{ background: "#4472C4", color: "#fff", border: "0.5px solid #999", padding: "1px", fontSize: "4px" }}>02/JAN</th>
          <th style={{ background: "#4472C4", color: "#fff", border: "0.5px solid #999", padding: "1px", fontSize: "4px" }}>09/JAN</th>
          <th style={{ background: "#4472C4", color: "#fff", border: "0.5px solid #999", padding: "1px", fontSize: "4px" }}>TOTAL</th>
          <th style={{ background: "#4472C4", color: "#fff", border: "0.5px solid #999", padding: "1px", fontSize: "4px" }}>VLR R$</th>
        </tr>
      </thead>
      <tbody>
        <tr><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>1</td><td style={{ border: "0.5px solid #ccc", padding: "1px" }}>LENÇOL</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>10</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>8</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center", fontWeight: "bold" }}>18</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right" }}>54,00</td></tr>
        <tr><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>2</td><td style={{ border: "0.5px solid #ccc", padding: "1px" }}>TOALHA</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>15</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>12</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center", fontWeight: "bold" }}>27</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right" }}>40,50</td></tr>
        <tr><td colSpan={2} style={{ border: "0.5px solid #ccc", padding: "1px", fontWeight: "bold", background: "#FEF9C3" }}>CONTRATO</td><td colSpan={3} style={{ border: "0.5px solid #ccc", padding: "1px", background: "#FEF9C3" }}></td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right", background: "#FEF9C3", fontWeight: "bold" }}>500,00</td></tr>
        <tr><td colSpan={5} style={{ background: "#4472C4", color: "#fff", border: "0.5px solid #999", padding: "1px", textAlign: "right", fontWeight: "bold" }}>TOTAL</td><td style={{ background: "#FFC000", border: "0.5px solid #999", padding: "1px", textAlign: "right", fontWeight: "bold" }}>594,50</td></tr>
      </tbody>
    </table>
  </div>
);

const PreviewMapaPecas = () => (
  <div className="mt-2 border rounded p-2 bg-white text-[6px] leading-tight" style={{ fontFamily: "Arial, sans-serif" }}>
    <div className="flex justify-between" style={{ background: "#FEF9C3", padding: "2px 3px", fontSize: "5px", fontWeight: "bold", border: "0.5px solid #ccc" }}>
      <span>ROL: 5001</span><span>DT.ENTRADA: 02/01/2025</span><span>PREV.ENTR.:</span>
    </div>
    <table className="w-full border-collapse" style={{ fontSize: "5px" }}>
      <thead>
        <tr>
          <th style={{ background: "#FEF9C3", border: "0.5px solid #ccc", padding: "1px", fontSize: "4px", textAlign: "left" }}>DESCRIÇÃO</th>
          <th style={{ background: "#FEF9C3", border: "0.5px solid #ccc", padding: "1px", fontSize: "4px" }}>COMPL.</th>
          <th style={{ background: "#FEF9C3", border: "0.5px solid #ccc", padding: "1px", fontSize: "4px" }}>Q.CLI.</th>
          <th style={{ background: "#FEF9C3", border: "0.5px solid #ccc", padding: "1px", fontSize: "4px" }}>QTD.</th>
          <th style={{ background: "#FEF9C3", border: "0.5px solid #ccc", padding: "1px", fontSize: "4px" }}>UNIT.</th>
          <th style={{ background: "#FEF9C3", border: "0.5px solid #ccc", padding: "1px", fontSize: "4px" }}>TOTAL</th>
        </tr>
      </thead>
      <tbody>
        <tr><td style={{ border: "0.5px solid #ccc", padding: "1px" }}>LENÇOL</td><td style={{ border: "0.5px solid #ccc", padding: "1px" }}></td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}></td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>10</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right" }}>3,00</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right" }}>30,00</td></tr>
        <tr><td style={{ border: "0.5px solid #ccc", padding: "1px" }}>TOALHA</td><td style={{ border: "0.5px solid #ccc", padding: "1px" }}></td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}></td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>15</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right" }}>1,50</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right" }}>22,50</td></tr>
        <tr><td colSpan={3} style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right", fontWeight: "bold" }}>TOTAIS DO ROL:</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center", fontWeight: "bold" }}>25</td><td style={{ border: "0.5px solid #ccc", padding: "1px" }}></td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right", fontWeight: "bold" }}>52,50</td></tr>
      </tbody>
    </table>
    <div style={{ background: "#E5E7EB", padding: "2px 3px", textAlign: "right", fontWeight: "bold", fontSize: "5px", border: "0.5px solid #ccc", marginTop: "2px" }}>
      TOTAL GERAL R$ 52,50
    </div>
  </div>
);

const PreviewMapaMensal = () => (
  <div className="mt-2 border rounded p-2 bg-white text-[6px] leading-tight" style={{ fontFamily: "Arial, sans-serif" }}>
    <div className="text-center" style={{ fontWeight: "bold", fontSize: "6px", padding: "2px", border: "0.5px solid #ccc" }}>
      Mapa Mensal de Peças
    </div>
    <table className="w-full border-collapse mt-0.5" style={{ fontSize: "4.5px" }}>
      <thead>
        <tr>
          <th style={{ background: "#f0f0f0", border: "0.5px solid #ccc", padding: "1px", textAlign: "left", fontSize: "4px" }}>Peça</th>
          <th style={{ background: "#f0f0f0", border: "0.5px solid #ccc", padding: "1px", fontSize: "3.5px", textAlign: "center" }}>DIA<br/>02</th>
          <th style={{ background: "#f0f0f0", border: "0.5px solid #ccc", padding: "1px", fontSize: "3.5px", textAlign: "center" }}>DIA<br/>09</th>
          <th style={{ background: "#f0f0f0", border: "0.5px solid #ccc", padding: "1px", fontSize: "3.5px", textAlign: "center" }}>DIA<br/>16</th>
          <th style={{ background: "#f0f0f0", border: "0.5px solid #ccc", padding: "1px", fontSize: "3.5px", textAlign: "center" }}>DIA<br/>23</th>
          <th style={{ background: "#f0f0f0", border: "0.5px solid #ccc", padding: "1px", fontSize: "4px" }}>Qtd</th>
          <th style={{ background: "#f0f0f0", border: "0.5px solid #ccc", padding: "1px", fontSize: "4px" }}>Vlr.Unit</th>
          <th style={{ background: "#f0f0f0", border: "0.5px solid #ccc", padding: "1px", fontSize: "4px" }}>Vlr.Total</th>
        </tr>
      </thead>
      <tbody>
        <tr><td style={{ border: "0.5px solid #ccc", padding: "1px" }}>LENÇOL</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>10</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>8</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>12</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>9</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right", fontWeight: "bold" }}>39</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right" }}>3,00</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right", fontWeight: "bold" }}>117,00</td></tr>
        <tr><td style={{ border: "0.5px solid #ccc", padding: "1px" }}>TOALHA</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>15</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>12</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>18</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "center" }}>14</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right", fontWeight: "bold" }}>59</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right" }}>1,50</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right", fontWeight: "bold" }}>88,50</td></tr>
        <tr><td colSpan={5} style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right", fontWeight: "bold", background: "#e0e0e0" }}>Total Dept:</td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right", fontWeight: "bold", background: "#e0e0e0" }}>98</td><td style={{ border: "0.5px solid #ccc", padding: "1px", background: "#e0e0e0" }}></td><td style={{ border: "0.5px solid #ccc", padding: "1px", textAlign: "right", fontWeight: "bold", background: "#e0e0e0" }}>205,50</td></tr>
      </tbody>
    </table>
  </div>
);

const previewComponents: Record<TipoRelatorio, React.FC> = {
  detalhado: PreviewDetalhado,
  mapa_pecas: PreviewMapaPecas,
  mapa_mensal: PreviewMapaMensal,
};

const tiposRelatorio = [
  {
    key: "detalhado" as TipoRelatorio,
    label: BILLING_REPORT_LABELS.detalhado,
    description: "Cabeçalho azul, colunas por data/ROL, linha CONTRATO",
    icon: FileText,
  },
  {
    key: "mapa_pecas" as TipoRelatorio,
    label: BILLING_REPORT_LABELS.mapa_pecas,
    description: "Detalhado por ROL/data de entrada com Q.CLI",
    icon: Table2,
  },
  {
    key: "mapa_mensal" as TipoRelatorio,
    label: BILLING_REPORT_LABELS.mapa_mensal,
    description: "Matriz com dias do mês e totais",
    icon: Grid,
  },
];

export const ClienteConfiguracao = ({ clienteId, onSave }: ClienteConfiguracaoProps) => {
  const { allowed: canManageAgenda } = usePermissaoModulo("agenda");
  const { configuracao, isLoading, upsertConfiguracao } = useConfiguracaoCliente(clienteId);
  const { regenerarAgendamentos, isLoading: isGeneratingAgendamentos } = useAgendamentosRecorrentes();

  const [codigoAcesso, setCodigoAcesso] = useState("Não gerado");
  const [linkAcesso, setLinkAcesso] = useState("");
  const [frequencia, setFrequencia] = useState<Frequencia>("semanal");
  const [retiradaAtiva, setRetiradaAtiva] = useState(false);
  const [entregaAtiva, setEntregaAtiva] = useState(false);
  const [diasRetirada, setDiasRetirada] = useState<string[]>([]);
  const [diasEntrega, setDiasEntrega] = useState<string[]>([]);
  const [horarioRetirada, setHorarioRetirada] = useState("");
  const [horarioEntrega, setHorarioEntrega] = useState("");
  const [tipoRelatorio, setTipoRelatorio] = useState<TipoRelatorio>("detalhado");

  // Carregar dados existentes
  useEffect(() => {
    if (configuracao) {
      setCodigoAcesso(configuracao.codigo_acesso || "Não gerado");
      setLinkAcesso(configuracao.link_acesso || "");
      setFrequencia((configuracao.frequencia as Frequencia) || "semanal");
      setRetiradaAtiva(configuracao.retirada_ativa ?? Boolean(configuracao.dias_retirada?.length));
      setEntregaAtiva(configuracao.entrega_ativa ?? Boolean(configuracao.dias_entrega?.length));
      setDiasRetirada(configuracao.dias_retirada || []);
      setDiasEntrega(configuracao.dias_entrega || []);
      setHorarioRetirada(configuracao.horario_retirada || "");
      setHorarioEntrega(configuracao.horario_entrega || "");
      setTipoRelatorio((configuracao.tipo_relatorio as TipoRelatorio) || "detalhado");
    }
  }, [configuracao]);

  // Reset when clienteId changes to null
  useEffect(() => {
    if (!clienteId) {
      setCodigoAcesso("Não gerado");
      setLinkAcesso("");
      setFrequencia("semanal");
      setRetiradaAtiva(false);
      setEntregaAtiva(false);
      setDiasRetirada([]);
      setDiasEntrega([]);
      setHorarioRetirada("");
      setHorarioEntrega("");
      setTipoRelatorio("detalhado");
    }
  }, [clienteId]);

  const handleGerarCodigo = async () => {
    const codigo = generatePortalAccessCode();
    const baseUrl = window.location.origin;
    const link = `${baseUrl}/portal/${encodeURIComponent(codigo)}`;
    setCodigoAcesso(codigo);
    setLinkAcesso(link);

    // Salvar imediatamente no banco
    if (clienteId) {
      try {
        await upsertConfiguracao.mutateAsync({
          cliente_id: clienteId,
          codigo_acesso: codigo,
          link_acesso: link,
          tipo_relatorio: tipoRelatorio,
          frequencia: frequencia,
          retirada_ativa: retiradaAtiva,
          entrega_ativa: entregaAtiva,
          dias_retirada: diasRetirada,
          dias_entrega: diasEntrega,
          horario_retirada: horarioRetirada || null,
          horario_entrega: horarioEntrega || null,
        });
        toast.success("Código de acesso gerado e salvo!");
      } catch (error) {
        console.error("Erro ao salvar código:", error);
        toast.error("Erro ao salvar código de acesso");
      }
    }
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(linkAcesso);
    toast.success("Link copiado para a área de transferência!");
  };

  const toggleDiaRetirada = (dia: string) => {
    setDiasRetirada((prev) =>
      prev.includes(dia) ? prev.filter((d) => d !== dia) : [...prev, dia]
    );
  };

  const toggleDiaEntrega = (dia: string) => {
    setDiasEntrega((prev) =>
      prev.includes(dia) ? prev.filter((d) => d !== dia) : [...prev, dia]
    );
  };

  const handleSave = async () => {
    if (!clienteId) {
      toast.error("Salve os dados básicos do cliente primeiro.");
      return;
    }
    if (canManageAgenda && retiradaAtiva && diasRetirada.length === 0) {
      toast.error("Selecione ao menos um dia para a retirada ou desative essa programação.");
      return;
    }
    if (canManageAgenda && entregaAtiva && diasEntrega.length === 0) {
      toast.error("Selecione ao menos um dia para a entrega ou desative essa programação.");
      return;
    }

    try {
      await upsertConfiguracao.mutateAsync({
        cliente_id: clienteId,
        codigo_acesso: codigoAcesso !== "Não gerado" ? codigoAcesso : null,
        link_acesso: linkAcesso || null,
        frequencia: frequencia,
        retirada_ativa: retiradaAtiva,
        entrega_ativa: entregaAtiva,
        dias_retirada: diasRetirada,
        dias_entrega: diasEntrega,
        horario_retirada: horarioRetirada || null,
        horario_entrega: horarioEntrega || null,
        tipo_relatorio: tipoRelatorio,
      });

      if (!canManageAgenda) {
        onSave();
        return;
      }

      const agendamentos = gerarAgendamentosDoCliente(clienteId, {
        frequencia,
        dias_retirada: retiradaAtiva ? diasRetirada : [],
        dias_entrega: entregaAtiva ? diasEntrega : [],
        horario_retirada: horarioRetirada || null,
        horario_entrega: horarioEntrega || null,
      });
      const scheduleUpdated = await regenerarAgendamentos(clienteId, agendamentos);
      if (scheduleUpdated) onSave();
    } catch (error) {
      console.error("Erro ao salvar configuração e agenda:", error);
    }
  };

  const isSaving = upsertConfiguracao.isPending || isGeneratingAgendamentos;

  if (isLoading && clienteId) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
        <span className="ml-2 text-muted-foreground">Carregando configurações...</span>
      </div>
    );
  }

  if (!clienteId) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
        <p>Salve os dados básicos do cliente primeiro para continuar.</p>
      </div>
    );
  }

  return (
    <div className="pdv-client-settings space-y-6 mt-6">
      {/* Tipo de Relatório para Faturamento */}
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-base font-semibold">Tipo de Relatório para Faturamento</CardTitle>
          <p className="text-xs text-muted-foreground">
            Selecione o formato de relatório que será enviado ao cliente
          </p>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {tiposRelatorio.map((tipo) => {
              const Icon = tipo.icon;
              const isSelected = tipoRelatorio === tipo.key;
              return (
                <button
                  key={tipo.key}
                  type="button"
                  onClick={() => setTipoRelatorio(tipo.key)}
                  className={cn(
                    "flex flex-col items-start p-4 rounded-lg border-2 text-left transition-colors",
                    isSelected
                      ? "border-primary bg-primary/5"
                      : "border-transparent bg-muted/50 hover:bg-muted hover:border-muted-foreground/20"
                  )}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <Icon
                      className={cn(
                        "w-5 h-5",
                        isSelected ? "text-primary" : "text-muted-foreground"
                      )}
                    />
                    {isSelected && (
                      <div className="w-4 h-4 rounded-full bg-primary flex items-center justify-center">
                        <Check className="w-3 h-3 text-primary-foreground" />
                      </div>
                    )}
                  </div>
                  <p className={cn("font-medium text-sm", isSelected && "text-primary")}>
                    {tipo.label}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">{tipo.description}</p>
                  {(() => { const Preview = previewComponents[tipo.key]; return <Preview />; })()}
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Acesso ao Portal do Cliente */}
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-base font-semibold">Acesso ao Portal do Cliente</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-2">
              <label className="text-xs text-muted-foreground">Código de Acesso</label>
              <div className="flex gap-2">
                <Input
                  value={codigoAcesso}
                  readOnly
                  className="bg-muted/50"
                />
                <Button onClick={handleGerarCodigo}>
                  Gerar
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-xs text-muted-foreground">Link de Acesso</label>
              <div className="flex gap-2">
                <Input
                  value={linkAcesso}
                  readOnly
                  className="bg-muted/50"
                />
                <Button
                  variant="outline"
                  size="icon"
                  onClick={handleCopyLink}
                  disabled={!linkAcesso}
                >
                  <Copy className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {!canManageAgenda && <p className="rounded-lg border bg-muted/20 p-3 text-sm text-muted-foreground">A agenda recorrente é somente leitura para este perfil. As preferências de relatório e acesso podem ser salvas sem alterar agendamentos.</p>}
      {/* Frequência */}
      <fieldset disabled={!canManageAgenda} className="space-y-2">
        <label className="text-sm font-medium text-foreground">Frequência</label>
        <div className="flex gap-0">
          <Button
            type="button"
            variant={frequencia === "diaria" ? "default" : "outline"}
            className={`rounded-r-none ${frequencia === "diaria" ? "" : "border-r-0"}`}
            onClick={() => setFrequencia("diaria")}
          >
            Diária
          </Button>
          <Button
            type="button"
            variant={frequencia === "semanal" ? "default" : "outline"}
            className="rounded-none border-r-0"
            onClick={() => setFrequencia("semanal")}
          >
            Semanal
          </Button>
          <Button
            type="button"
            variant={frequencia === "quinzenal" ? "default" : "outline"}
            className="rounded-none border-r-0"
            onClick={() => setFrequencia("quinzenal")}
          >
            Quinzenal
          </Button>
          <Button
            type="button"
            variant={frequencia === "mensal" ? "default" : "outline"}
            className="rounded-l-none"
            onClick={() => setFrequencia("mensal")}
          >
            Mensal
          </Button>
        </div>
      </fieldset>

      {/* Configuração de Retirada e Entrega */}
      <fieldset disabled={!canManageAgenda} className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Retirada */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3 pb-4">
            <div><CardTitle className="text-base font-semibold">Configuração de Retirada</CardTitle><p className="mt-1 text-xs text-muted-foreground">Desative para este cliente não aparecer na agenda de coletas.</p></div>
            <div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">{retiradaAtiva ? "Ativa" : "Desativada"}</span><Switch checked={retiradaAtiva} onCheckedChange={setRetiradaAtiva} aria-label="Ativar retirada programada para este cliente" /></div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2" aria-disabled={!retiradaAtiva}>
              <label className="text-xs text-primary font-medium">Dias de Retirada</label>
              <div className="flex gap-1">
                {diasSemana.map((dia) => (
                  <Button
                    key={dia.key}
                    type="button"
                    variant={diasRetirada.includes(dia.key) ? "default" : "outline"}
                    size="sm"
                    className="px-3"
                    onClick={() => toggleDiaRetirada(dia.key)}
                    disabled={!retiradaAtiva}
                  >
                    {dia.label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-xs text-muted-foreground">Horário da Retirada</label>
              <div className="relative">
                <Clock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  type="time"
                  placeholder="--:--"
                  value={horarioRetirada}
                  onChange={(e) => setHorarioRetirada(e.target.value)}
                  className="pl-10"
                  disabled={!retiradaAtiva}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Entrega */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3 pb-4">
            <div><CardTitle className="text-base font-semibold">Configuração de Entrega</CardTitle><p className="mt-1 text-xs text-muted-foreground">Desative para este cliente não aparecer na agenda de Delivery.</p></div>
            <div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">{entregaAtiva ? "Ativa" : "Desativada"}</span><Switch checked={entregaAtiva} onCheckedChange={setEntregaAtiva} aria-label="Ativar entrega programada para este cliente" /></div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs text-primary font-medium">Dias de Entrega</label>
              <div className="flex gap-1">
                {diasSemana.map((dia) => (
                  <Button
                    key={dia.key}
                    type="button"
                    variant={diasEntrega.includes(dia.key) ? "default" : "outline"}
                    size="sm"
                    className="px-3"
                    onClick={() => toggleDiaEntrega(dia.key)}
                    disabled={!entregaAtiva}
                  >
                    {dia.label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-xs text-muted-foreground">Horário da Entrega</label>
              <div className="relative">
                <Clock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  type="time"
                  placeholder="--:--"
                  value={horarioEntrega}
                  onChange={(e) => setHorarioEntrega(e.target.value)}
                  className="pl-10"
                  disabled={!entregaAtiva}
                />
              </div>
            </div>
          </CardContent>
        </Card>
      </fieldset>

      {/* Footer Buttons */}
      <div className="flex items-center justify-end pt-4">
        <Button onClick={handleSave} className="gap-2" disabled={isSaving}>
          {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
          Salvar operação
        </Button>
      </div>
    </div>
  );
};
