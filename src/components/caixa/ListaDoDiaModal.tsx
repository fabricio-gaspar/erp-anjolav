import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { format, isValid, parseISO } from "date-fns";
import {
  CalendarDays,
  CircleAlert,
  Download,
  FileText,
  Loader2,
  Package,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useClienteDirectory } from "@/hooks/useClienteDirectory";
import { sanitizeClientDirectorySearch } from "@/lib/clientDirectory";
import { ConsultaClientes } from "@/components/relatorios/ConsultaClientes";
import { useListaDiaRols } from "@/hooks/useListaDiaRols";
import {
  LISTA_DIA_SITUACOES,
  LISTA_DIA_TIPOS_RELATORIO,
  LISTA_DIA_TITULOS,
  agruparListaDia,
  calcularTotaisListaDia,
  formatarQuantidades,
  usaPeriodoDePrevisao,
  type ListaDiaFiltros,
  type ListaDiaModelo,
  type ListaDiaSituacao,
  type ListaDiaTipoRelatorio,
} from "@/lib/listaDiaRols";
import { imprimirListaDiaRols } from "@/lib/listaDiaRolsPrint";
import { downloadCsv } from "@/lib/csvExport";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { toast } from "sonner";

interface ListaDoDiaModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenAgenda?: () => void;
  embedded?: boolean;
  showDirectory?: boolean;
}

const MODELO_LABELS: Record<ListaDiaModelo, string> = {
  com_valor: "Com valor",
  sem_valor: "Sem valor",
};

const SITUACAO_LABELS: Record<ListaDiaSituacao, string> = {
  todos: "Todos",
  receber_ou_devolver: "A receber ou peças a devolver",
  receber: "A receber",
  pecas_a_devolver: "Peças a devolver",
};

const ROLS_VAZIOS: never[] = [];

function criarFiltrosIniciais(): ListaDiaFiltros {
  const hoje = format(new Date(), "yyyy-MM-dd");
  return {
    tipoRelatorio: "entrada",
    dataEntradaInicio: hoje,
    dataEntradaFim: hoje,
    previsaoInicio: "",
    previsaoFim: "",
    modelo: "com_valor",
    situacao: "todos",
    numeroRol: "",
    clienteId: "",
    etapa: "todos",
    pagamento: "todos",
    buscaCliente: "",
    entregaInicio: "",
    entregaFim: "",
    deliverySituacao: "todos",
  };
}

function formatarData(valor: string | null): string {
  if (!valor) return "—";
  const data = parseISO(valor);
  return isValid(data) ? format(data, "dd/MM/yyyy") : "—";
}

function formatarMoeda(valor: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(valor);
}

function formatarSituacao(valor: string | null): string {
  if (!valor) return "Não informado";
  const nomes: Record<string, string> = {
    expedicao: "Expedição", separacao: "Separação", balcao: "Balcão",
    nao_iniciada: "Não iniciada", nao_aplicavel: "Não aplicável",
    tentativa_falha: "Tentativa de entrega sem sucesso", em_rota: "Em rota",
  };
  if (nomes[valor]) return nomes[valor];
  const texto = valor.replace(/_/g, " ");
  return texto.charAt(0).toLocaleUpperCase("pt-BR") + texto.slice(1);
}

function formatarEtapa(valor: string | null): string {
  return valor === "retirada" ? "Recebido" : formatarSituacao(valor);
}

function resumoPeriodo(filtros: ListaDiaFiltros): string {
  const descrever = (rotulo: string, inicio: string, fim: string) => {
    if (!inicio && !fim) return null;
    if (inicio && fim) return `${rotulo}: ${formatarData(inicio)} a ${formatarData(fim)}`;
    return inicio ? `${rotulo}: a partir de ${formatarData(inicio)}` : `${rotulo}: até ${formatarData(fim)}`;
  };
  const periodos = [
    descrever("Entrada", filtros.dataEntradaInicio, filtros.dataEntradaFim),
    descrever("Previsão", filtros.previsaoInicio, filtros.previsaoFim),
    descrever("Entrega realizada", filtros.entregaInicio || "", filtros.entregaFim || ""),
  ].filter(Boolean);
  return periodos.join(" · ") || "Todo o período";
}

function tituloGrupo(chave: string, titulo: string): string {
  return chave.startsWith("entrada:")
    ? `Data de entrada: ${formatarData(titulo)}`
    : `Cliente: ${titulo}`;
}

function FiltroData({
  id,
  label,
  value,
  min,
  max,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  min?: string;
  max?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-xs font-semibold text-foreground">{label}</Label>
      <Input id={id} type="date" value={value} min={min} max={max} onChange={(event) => onChange(event.target.value)} className="h-10" />
    </div>
  );
}

export function ListaDoDiaModal(props: ListaDoDiaModalProps) {
  const { activeTenant, session } = useAuth();
  const { activeArea } = useWorkspace();
  return props.open ? <ListaDoDiaContent key={[session?.user.id, activeTenant?.id, activeArea].join("/")} {...props} /> : null;
}

function ListaDoDiaContent({ open, onOpenChange, onOpenAgenda, embedded = false, showDirectory = false }: ListaDoDiaModalProps) {
  const { activeTenant } = useAuth();
  const { activeArea } = useWorkspace();
  const location = useLocation();
  const [filtros, setFiltros] = useState<ListaDiaFiltros>(criarFiltrosIniciais);
  const [abaAtiva, setAbaAtiva] = useState("geral");
  const [consultado, setConsultado] = useState(false);
  const [buscaCadastro, setBuscaCadastro] = useState("");
  const [nomeSelecionado, setNomeSelecionado] = useState("");
  const [modoCliente, setModoCliente] = useState("rols");
  const [abrirOpcoes, setAbrirOpcoes] = useState(false);
  const cadastroAtivo = showDirectory && abaAtiva === "cliente" && modoCliente === "cadastro";
  const termo = sanitizeClientDirectorySearch(buscaCadastro);
  const buscarOpcoes = abaAtiva === "cliente" && !cadastroAtivo && (termo.length >= 2 || (!termo && abrirOpcoes));
  const opcoes = useClienteDirectory({ page: 1, pageSize: 50, search: termo, status: "all", enabled: buscarOpcoes });
  const clientes = buscarOpcoes ? opcoes.data?.clientes ?? [] : [];
  const faltaCliente = !filtros.clienteId && (filtros.tipoRelatorio === "extrato" || Boolean(buscaCadastro.trim()));
  const datasInvalidas = [
    [filtros.dataEntradaInicio, filtros.dataEntradaFim],
    [filtros.previsaoInicio, filtros.previsaoFim],
    [filtros.entregaInicio || "", filtros.entregaFim || ""],
  ].some(([inicio, fim]) => Boolean(inicio && fim && inicio > fim));
  const consulta = useListaDiaRols(filtros, consultado && !cadastroAtivo && !datasInvalidas && !faltaCliente);
  const rols = (consultado ? consulta.data?.rols : undefined) ?? ROLS_VAZIOS;
  const grupos = useMemo(() => agruparListaDia(rols, filtros.tipoRelatorio), [filtros.tipoRelatorio, rols]);
  const totais = useMemo(() => calcularTotaisListaDia(rols), [rols]);
  const comValor = filtros.modelo === "com_valor";
  const resumoFiltros = [
    resumoPeriodo(filtros), SITUACAO_LABELS[filtros.situacao], MODELO_LABELS[filtros.modelo],
    filtros.etapa && filtros.etapa !== "todos" ? `Etapa: ${formatarEtapa(filtros.etapa)}` : null,
    filtros.pagamento && filtros.pagamento !== "todos" ? `Pagamento: ${formatarSituacao(filtros.pagamento)}` : null,
    filtros.buscaCliente ? `Busca: ${filtros.buscaCliente}` : null,
    filtros.numeroRol ? `ROL: ${filtros.numeroRol}` : null,
    filtros.deliverySituacao && filtros.deliverySituacao !== "todos" ? `Entrega: ${filtros.deliverySituacao === "entregue" ? "Entregue" : "Para entregar"}` : null,
    filtros.clienteId ? `Cliente: ${nomeSelecionado}` : null,
  ].filter(Boolean).join(" · ");
  const totalColunas = comValor ? 16 : 13;
  const titulo = LISTA_DIA_TITULOS[filtros.tipoRelatorio];
  const orderLink = (id: string) => {
    const params = new URLSearchParams({ id });
    if (location.pathname.startsWith("/admin")) {
      const operation = new URLSearchParams(location.search).get("operacao");
      if (operation) params.set("operacao", operation);
      return `/admin/operacoes/ordens?${params}`;
    }
    return `/pdv/${activeArea === "industrial" ? "industrial" : "domestico"}/ordens?${params}`;
  };

  const atualizarFiltros = (atualizacao: Partial<ListaDiaFiltros>) => {
    setConsultado(false);
    setFiltros((atual) => ({ ...atual, ...atualizacao }));
  };

  const trocarTipoRelatorio = (tipoRelatorio: ListaDiaTipoRelatorio) => {
    const hoje = format(new Date(), "yyyy-MM-dd");
    setConsultado(false);
    setFiltros((atual) => {
      const porPrevisao = usaPeriodoDePrevisao(tipoRelatorio);
      const todasPendencias = ["abertos", "producao", "prontos", "cliente", "extrato"].includes(tipoRelatorio);
      const porEntregaRealizada = tipoRelatorio === "delivery_realizado";
      return {
        ...atual,
        tipoRelatorio,
        dataEntradaInicio: porPrevisao || todasPendencias || porEntregaRealizada ? "" : hoje,
        dataEntradaFim: porPrevisao || todasPendencias || porEntregaRealizada ? "" : hoje,
        previsaoInicio: porPrevisao && !todasPendencias ? hoje : "",
        previsaoFim: porPrevisao && !todasPendencias ? hoje : "",
        entregaInicio: porEntregaRealizada ? hoje : "",
        entregaFim: porEntregaRealizada ? hoje : "",
        etapa: "todos",
        deliverySituacao: "todos",
      };
    });
  };

  const limparFiltros = () => {
    setConsultado(false);
    setBuscaCadastro("");
    setNomeSelecionado("");
    setAbrirOpcoes(false);
    setFiltros(criarFiltrosIniciais());
  };

  const exportarCsv = () => {
    if (rols.length === 0 || consulta.data?.resultadoLimitado) return;
    const colunas = [
      { header: "ROL", value: (rol: typeof rols[number]) => rol.numero },
      { header: "Cliente", value: (rol: typeof rols[number]) => rol.clienteNome },
      { header: "Telefone", value: (rol: typeof rols[number]) => rol.telefone },
      { header: "Entrada", value: (rol: typeof rols[number]) => formatarData(rol.dataEntrada) },
      { header: "Previsão de entrega", value: (rol: typeof rols[number]) => formatarData(rol.dataPrevisao) },
      { header: "Entrega realizada", value: (rol: typeof rols[number]) => formatarData(rol.dataEntrega) },
      { header: "Etapa", value: (rol: typeof rols[number]) => formatarEtapa(rol.status) },
      { header: "Pagamento", value: (rol: typeof rols[number]) => formatarSituacao(rol.statusPagamento) },
      { header: "Atendente", value: (rol: typeof rols[number]) => rol.atendenteNome || "Não identificado" },
      { header: "Situação logística", value: (rol: typeof rols[number]) => formatarSituacao(rol.statusLogistica) },
      { header: "Modalidade e endereço", value: (rol: typeof rols[number]) => [formatarSituacao(rol.modalidade), rol.endereco].filter(Boolean).join(" · ") },
      { header: "Quantidades por unidade", value: (rol: typeof rols[number]) => formatarQuantidades(rol.quantidades) },
      { header: "Quantidades em aberto por unidade", value: (rol: typeof rols[number]) => formatarQuantidades(rol.quantidadesAbertas) },
      ...(comValor ? [
        { header: "Valor total", value: (rol: typeof rols[number]) => rol.valorTotal.toFixed(2) },
        { header: "Valor pago", value: (rol: typeof rols[number]) => rol.valorPago.toFixed(2) },
        { header: "Valor aberto", value: (rol: typeof rols[number]) => rol.valorAberto.toFixed(2) },
      ] : []),
    ];
    downloadCsv(
      `lista-rols-${activeArea}-${filtros.tipoRelatorio}-${format(new Date(), "yyyy-MM-dd")}.csv`,
      rols,
      colunas,
    );
  };

  const imprimir = () => {
    if (rols.length === 0 || consulta.data?.resultadoLimitado) {
      toast.error("Não há ROLs para imprimir com os filtros atuais.");
      return;
    }
    const agendado = imprimirListaDiaRols({
      empresa: activeTenant?.name || "AnjoLav",
      titulo,
      filtroDescricao: resumoFiltros,
      grupos,
      totais,
      comValor,
    });
    if (!agendado) toast.error("O navegador bloqueou a janela de impressão. Libere os pop-ups e tente novamente.");
  };

  const abrirAgenda = () => {
    onOpenChange(false);
    onOpenAgenda?.();
  };

  const tipoConsulta = (
    <div className="report-query-type grid max-w-md gap-1.5">
      <Label htmlFor="lista-dia-tipo">Consulta de ROLs</Label>
      <select id="lista-dia-tipo" className="h-10 rounded-md border bg-background px-3 text-sm" value={filtros.tipoRelatorio} onChange={e => trocarTipoRelatorio(e.target.value as ListaDiaTipoRelatorio)}>
        {LISTA_DIA_TIPOS_RELATORIO.map(tipo => <option key={tipo} value={tipo}>{LISTA_DIA_TITULOS[tipo]}</option>)}
      </select>
    </div>
  );

  const conteudo = (
      <>
        {!embedded && <header>
          <DialogTitle className="flex items-center gap-2"><CalendarDays className="h-4 w-4" />Lista do dia e ROLs</DialogTitle>
          <DialogDescription>Escolha os filtros e consulte os pedidos.</DialogDescription>
        </header>}
        <div className={embedded ? "min-w-0 space-y-3" : "pdv-day-body space-y-3"}>
          <Tabs value={abaAtiva} onValueChange={aba => { setAbaAtiva(aba); setConsultado(false); }}>
            <div className={embedded ? "report-query-tools" : undefined}>
              <TabsList className="h-auto w-full justify-start sm:w-auto">
                <TabsTrigger value="geral" className="gap-2"><FileText className="h-4 w-4" />Geral</TabsTrigger>
                <TabsTrigger value="rol" className="gap-2"><Search className="h-4 w-4" />ROL</TabsTrigger>
                <TabsTrigger value="cliente" className="gap-2">Cliente</TabsTrigger>
              </TabsList>
              {embedded && abaAtiva === "geral" && tipoConsulta}
            </div>

            <TabsContent value="geral" className="mt-4">
              <div className="space-y-3">
                {!embedded && tipoConsulta}
                <div className="space-y-3">
                  <section className="rounded-xl border bg-card p-4">
                    <h3 className="text-sm font-semibold">Períodos</h3>
                    <p className="mt-1 text-xs text-muted-foreground">Combine os períodos de entrada, previsão e entrega realizada, se necessário.</p>
                    <div className="report-query-periods mt-2 grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
                      <fieldset className="rounded-lg border border-dashed p-3">
                        <legend className="px-1 text-xs font-semibold text-muted-foreground">Data de entrada</legend>
                        <div className="grid grid-cols-2 gap-2 [&_input]:min-w-0">
                          <FiltroData id="lista-dia-entrada-inicio" label="Data inicial" value={filtros.dataEntradaInicio} max={filtros.dataEntradaFim || undefined} onChange={(dataEntradaInicio) => atualizarFiltros({ dataEntradaInicio })} />
                          <FiltroData id="lista-dia-entrada-fim" label="Data final" value={filtros.dataEntradaFim} min={filtros.dataEntradaInicio || undefined} onChange={(dataEntradaFim) => atualizarFiltros({ dataEntradaFim })} />
                        </div>
                      </fieldset>
                      <fieldset className="rounded-lg border border-dashed p-3">
                        <legend className="px-1 text-xs font-semibold text-muted-foreground">Previsão de entrega</legend>
                        <div className="grid grid-cols-2 gap-2 [&_input]:min-w-0">
                          <FiltroData id="lista-dia-previsao-inicio" label="Data inicial" value={filtros.previsaoInicio} max={filtros.previsaoFim || undefined} onChange={(previsaoInicio) => atualizarFiltros({ previsaoInicio })} />
                          <FiltroData id="lista-dia-previsao-fim" label="Data final" value={filtros.previsaoFim} min={filtros.previsaoInicio || undefined} onChange={(previsaoFim) => atualizarFiltros({ previsaoFim })} />
                        </div>
                      </fieldset>
                      <fieldset className="rounded-lg border border-dashed p-3">
                        <legend className="px-1 text-xs font-semibold text-muted-foreground">Entrega realizada</legend>
                        <div className="grid grid-cols-2 gap-2 [&_input]:min-w-0">
                          <FiltroData id="lista-dia-entrega-inicio" label="Data inicial" value={filtros.entregaInicio || ""} max={filtros.entregaFim || undefined} onChange={(entregaInicio) => atualizarFiltros({ entregaInicio })} />
                          <FiltroData id="lista-dia-entrega-fim" label="Data final" value={filtros.entregaFim || ""} min={filtros.entregaInicio || undefined} onChange={(entregaFim) => atualizarFiltros({ entregaFim })} />
                        </div>
                      </fieldset>
                    </div>
                  </section>

                  <section aria-label="Filtros do ROL" className="report-query-filters grid gap-4 rounded-xl border bg-card p-3 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="grid gap-1.5">
                      <Label htmlFor="lista-dia-busca">Cliente ou ROL</Label>
                      <Input id="lista-dia-busca" placeholder="Nome, telefone ou número" value={filtros.buscaCliente || ""} onChange={(event) => atualizarFiltros({ buscaCliente: event.target.value })} />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="lista-dia-etapa">Etapa do ROL</Label>
                      <select id="lista-dia-etapa" className="h-10 rounded-md border bg-background px-3 text-sm" value={filtros.etapa || "todos"} onChange={(event) => atualizarFiltros({ etapa: event.target.value })}>
                        <option value="todos">Todas as etapas ativas</option><option value="retirada">Recebido</option><option value="separacao">Separação</option><option value="lavagem">Lavagem</option><option value="secagem">Secagem</option><option value="passadoria">Passadoria</option><option value="embalagem">Embalagem</option><option value="expedicao">Expedição</option><option value="entregue">Entregue</option><option value="cancelada">Cancelado</option>
                      </select>
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="lista-dia-pagamento">Pagamento</Label>
                      <select id="lista-dia-pagamento" className="h-10 rounded-md border bg-background px-3 text-sm" value={filtros.pagamento || "todos"} onChange={(event) => atualizarFiltros({ pagamento: event.target.value })}>
                        <option value="todos">Todos</option><option value="pendente">Pendente</option><option value="parcial">Parcial</option><option value="pago">Pago</option>
                      </select>
                    </div>
                    {filtros.tipoRelatorio === "delivery_previsto" && <div className="grid gap-1.5">
                      <Label htmlFor="lista-dia-delivery-situacao">Situação da entrega</Label>
                      <select id="lista-dia-delivery-situacao" className="h-10 rounded-md border bg-background px-3 text-sm" value={filtros.deliverySituacao || "todos"} onChange={(event) => atualizarFiltros({ deliverySituacao: event.target.value as ListaDiaFiltros["deliverySituacao"] })}>
                        <option value="todos">Todas as entregas previstas</option><option value="para_entregar">Para entregar</option><option value="entregue">Entregues</option>
                      </select>
                    </div>}
                    <fieldset>
                      <legend className="text-sm font-semibold">Modelo</legend>
                      <div className="mt-2 space-y-2">
                        {(Object.keys(MODELO_LABELS) as ListaDiaModelo[]).map((modelo) => (
                          <label key={modelo} className="flex cursor-pointer items-center gap-2 text-sm">
                            <input type="radio" name="modelo-lista-dia" value={modelo} checked={filtros.modelo === modelo} onChange={() => atualizarFiltros({ modelo })} className="h-4 w-4 accent-primary" />
                            {MODELO_LABELS[modelo]}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <div className="grid gap-1.5">
                      <Label htmlFor="lista-dia-situacao" className="text-sm font-semibold">Situação</Label>
                      <Select value={filtros.situacao} onValueChange={(situacao) => atualizarFiltros({ situacao: situacao as ListaDiaSituacao })}>
                        <SelectTrigger id="lista-dia-situacao" className="h-10"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {LISTA_DIA_SITUACOES.map((situacao) => <SelectItem key={situacao} value={situacao}>{SITUACAO_LABELS[situacao]}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  </section>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="rol" className="mt-4">
              <section className="rounded-xl border bg-card p-4">
                <Label htmlFor="lista-dia-numero-rol" className="text-sm font-semibold">Número do ROL</Label>
                <p className="mt-1 text-xs text-muted-foreground">Use este filtro para encontrar um ROL específico dentro do período selecionado.</p>
                <div className="mt-3 max-w-md">
                  <Input id="lista-dia-numero-rol" value={filtros.numeroRol} onChange={(event) => atualizarFiltros({ numeroRol: event.target.value })} placeholder="Ex.: 2026-000020" inputMode="numeric" />
                </div>
              </section>
            </TabsContent>

            <TabsContent value="cliente" className="mt-4">
              {showDirectory && <div className="mb-3 grid max-w-md gap-1.5">
                <Label htmlFor="cliente-consulta">Consulta do cliente</Label>
                <select id="cliente-consulta" className="h-10 rounded-md border bg-background px-3 text-sm" value={modoCliente} onChange={e => { setModoCliente(e.target.value); setConsultado(false); }}>
                  <option value="rols">ROLs do cliente</option><option value="cadastro">Dados cadastrais</option>
                </select>
              </div>}
              {cadastroAtivo ? <ConsultaClientes /> : <section className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
                <div className="grid content-start gap-1.5">
                  <Label htmlFor="lista-dia-buscar-cliente">Buscar cliente</Label>
                  <Input id="lista-dia-buscar-cliente" type="search" placeholder="Nome, telefone ou CPF/CNPJ" value={buscaCadastro} onChange={e => {
                    setBuscaCadastro(e.target.value);
                    setNomeSelecionado("");
                    setAbrirOpcoes(false);
                    atualizarFiltros({ clienteId: "" });
                  }} />
                </div>
                <div className="grid content-start gap-1.5">
                  <Label htmlFor="lista-dia-cliente">Selecionar cliente</Label>
                  <select id="lista-dia-cliente" className="h-10 min-w-0 rounded-md border bg-background px-3 text-sm" value={filtros.clienteId}
                    onFocus={() => setAbrirOpcoes(true)} onChange={e => {
                      const id = e.target.value;
                      const cliente = clientes.find(c => c.id === id);
                      setNomeSelecionado(cliente?.nome_fantasia || cliente?.razao_social || "");
                      atualizarFiltros({ clienteId: id });
                    }}>
                    <option value="">{buscaCadastro.trim() ? "Selecione um cliente" : "Todos os clientes"}</option>
                    {filtros.clienteId && !clientes.some(c => c.id === filtros.clienteId) && <option value={filtros.clienteId}>{nomeSelecionado}</option>}
                    {clientes.map(c => <option key={c.id} value={c.id}>{c.nome_fantasia || c.razao_social}{c.telefone ? " · " + c.telefone : ""}</option>)}
                  </select>
                  {buscarOpcoes && opcoes.isFetching ? <p role="status" className="text-xs text-muted-foreground">Buscando clientes…</p>
                    : buscarOpcoes && opcoes.isError ? <p role="alert" className="text-xs text-destructive">Falha ao buscar. <button type="button" className="underline" onClick={() => void opcoes.refetch()}>Tentar novamente</button></p>
                    : buscarOpcoes && !clientes.length ? <p role="status" className="text-xs text-muted-foreground">Nenhum cliente encontrado.</p>
                    : buscarOpcoes && (opcoes.data?.total ?? 0) > clientes.length ? <p className="text-xs text-muted-foreground">Os primeiros 50 clientes estão na lista. Refine a busca para localizar os demais.</p>
                    : buscaCadastro.trim() && termo.length < 2 ? <p className="text-xs text-muted-foreground">Digite pelo menos dois caracteres.</p> : null}
                </div>
              </section>}
            </TabsContent>
          </Tabs>

          {!cadastroAtivo && <>
          <div className="flex flex-col gap-3 rounded-xl border border-primary/20 bg-primary/[0.03] p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-semibold">{titulo}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">{resumoFiltros}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={limparFiltros}><RotateCcw className="h-4 w-4" />Limpar</Button>
              <Button type="button" size="sm" disabled={datasInvalidas || faltaCliente || (consultado && consulta.isFetching)} onClick={() => consultado ? void consulta.refetch() : setConsultado(true)}><Search className="h-4 w-4" />Consultar</Button>
            </div>
          </div>

          {datasInvalidas ? (
            <div role="alert" className="rounded-xl border border-destructive/25 p-4 text-sm text-destructive">A data inicial deve ser anterior ou igual à data final em cada período.</div>
          ) : faltaCliente ? (
            <p className="text-sm text-muted-foreground">Escolha um cadastro na aba <button type="button" className="underline" onClick={() => { setModoCliente("rols"); setAbaAtiva("cliente"); }}>Cliente</button> para consultar.</p>
          ) : !consultado ? null : consulta.isFetching ? (
            <div className="flex min-h-64 items-center justify-center gap-2 rounded-xl border text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />Carregando lista de ROLs...
            </div>
          ) : consulta.error ? (
            <div role="alert" className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-xl border border-destructive/25 bg-destructive/5 p-6 text-center">
              <CircleAlert className="h-6 w-6 text-destructive" />
              <div><p className="font-semibold">Não foi possível carregar a Lista do Dia.</p><p className="mt-1 text-sm text-muted-foreground">Nenhum total foi calculado enquanto a consulta falhou.</p></div>
              <Button type="button" variant="outline" onClick={() => void consulta.refetch()}><RefreshCw className="mr-2 h-4 w-4" />Tentar novamente</Button>
            </div>
          ) : rols.length === 0 && consulta.data?.resultadoLimitado ? (
            <div role="alert" className="rounded-xl border border-amber-300 p-4 text-sm">A consulta está incompleta. Restrinja o período para verificar todos os ROLs antes de concluir que não há resultados.</div>
          ) : rols.length === 0 ? (
            <div className="flex min-h-56 flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center">
              <Package className="h-7 w-7 text-muted-foreground" />
              <p className="mt-3 font-semibold">Nenhum ROL encontrado</p>
              <p className="mt-1 max-w-lg text-sm text-muted-foreground">Não há ROLs que atendam aos filtros selecionados nesta operação.</p>
            </div>
          ) : (
            <>
              <div className="report-query-results flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold">Resultado da consulta</h3>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={consulta.data?.resultadoLimitado} onClick={exportarCsv}><Download className="h-4 w-4" />CSV</Button>
                  <Button type="button" size="sm" variant="outline" disabled={consulta.data?.resultadoLimitado} onClick={imprimir}><Printer className="h-4 w-4" />Imprimir</Button>
                </div>
              </div>
              {comValor && <p className="text-xs text-muted-foreground">Valores pagos e saldos representam a situação atual dos ROLs, não os recebimentos realizados no período filtrado.</p>}
              <div className={`grid grid-cols-2 gap-2 sm:grid-cols-3 ${comValor ? "xl:grid-cols-5" : "xl:grid-cols-3"}`}>
                <Resumo titulo="ROLs" valor={String(totais.rols)} />
                <Resumo titulo="Quantidades por unidade" valor={formatarQuantidades(totais.quantidades)} />
                <Resumo titulo="Em aberto por unidade" valor={formatarQuantidades(totais.quantidadesAbertas)} />
                {comValor && <Resumo titulo="Valor total" valor={formatarMoeda(totais.valorTotal)} />}
                {comValor && <Resumo titulo="Valor em aberto" valor={formatarMoeda(totais.valorAberto)} destaque />}
              </div>

              {consulta.data?.resultadoLimitado && (
                <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100">
                  <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  Resultado parcial: há mais ROLs do que o limite carregado. Restrinja as datas ou escolha um cliente para obter um relatório completo.
                </div>
              )}

              <div className="rounded-xl border">
                <Table className="report-query-table min-w-[900px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>ROL</TableHead>
                      <TableHead>Cliente</TableHead>
                      <TableHead>Telefone</TableHead>
                      <TableHead>Entrada</TableHead>
                      <TableHead>Prev. entrega</TableHead>
                      <TableHead>Entrega realizada</TableHead>
                      <TableHead>Etapa</TableHead>
                      <TableHead>Pagamento</TableHead>
                      <TableHead>Atendente</TableHead>
                      <TableHead>Logística</TableHead>
                      <TableHead>Modalidade e endereço</TableHead>
                      <TableHead className="text-right">Quantidades</TableHead>
                      <TableHead className="text-right">Em aberto</TableHead>
                      {comValor && <TableHead className="text-right">Vlr. total</TableHead>}
                      {comValor && <TableHead className="text-right">Vlr. pago</TableHead>}
                      {comValor && <TableHead className="text-right">Vlr. aberto</TableHead>}
                    </TableRow>
                  </TableHeader>
                  {grupos.map((grupo) => (
                    <TableBody key={grupo.chave}>
                      <TableRow className="bg-muted/45 hover:bg-muted/45">
                        <TableCell colSpan={totalColunas} className="py-2 text-xs font-bold uppercase tracking-wide text-primary">{tituloGrupo(grupo.chave, grupo.titulo)}</TableCell>
                      </TableRow>
                      {grupo.rols.map((rol) => (
                        <TableRow key={rol.id}>
                          <TableCell className="whitespace-nowrap font-semibold text-primary"><Link to={orderLink(rol.id)} aria-label={`Abrir ROL ${rol.numero}`} className="hover:underline">{rol.numero}</Link></TableCell>
                          <TableCell className="max-w-[240px] truncate font-medium" title={rol.clienteNome}>{rol.clienteNome}</TableCell>
                          <TableCell className="whitespace-nowrap">{rol.telefone || "—"}</TableCell>
                          <TableCell className="whitespace-nowrap">{formatarData(rol.dataEntrada)}</TableCell>
                          <TableCell className="whitespace-nowrap">{formatarData(rol.dataPrevisao)}</TableCell>
                          <TableCell className="whitespace-nowrap">{formatarData(rol.dataEntrega)}</TableCell>
                          <TableCell>{formatarEtapa(rol.status)}</TableCell>
                          <TableCell>{formatarSituacao(rol.statusPagamento)}</TableCell>
                          <TableCell>{rol.atendenteNome || "Não identificado"}</TableCell>
                          <TableCell>{formatarSituacao(rol.statusLogistica)}</TableCell>
                          <TableCell>{[formatarSituacao(rol.modalidade), rol.endereco].filter(Boolean).join(" · ")}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatarQuantidades(rol.quantidades)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatarQuantidades(rol.quantidadesAbertas)}</TableCell>
                          {comValor && <TableCell className="text-right tabular-nums">{formatarMoeda(rol.valorTotal)}</TableCell>}
                          {comValor && <TableCell className="text-right tabular-nums">{formatarMoeda(rol.valorPago)}</TableCell>}
                          {comValor && <TableCell className="text-right tabular-nums font-medium">{formatarMoeda(rol.valorAberto)}</TableCell>}
                        </TableRow>
                      ))}
                      <TableRow className="bg-muted/25 hover:bg-muted/25">
                        <TableCell colSpan={11} className="py-2 text-right text-xs font-semibold uppercase">Total do grupo</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{formatarQuantidades(grupo.quantidades)}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{formatarQuantidades(grupo.quantidadesAbertas)}</TableCell>
                        {comValor && <TableCell className="text-right font-semibold tabular-nums">{formatarMoeda(grupo.valorTotal)}</TableCell>}
                        {comValor && <TableCell className="text-right font-semibold tabular-nums">{formatarMoeda(grupo.rols.reduce((total, rol) => total + rol.valorPago, 0))}</TableCell>}
                        {comValor && <TableCell className="text-right font-semibold tabular-nums">{formatarMoeda(grupo.valorAberto)}</TableCell>}
                      </TableRow>
                    </TableBody>
                  ))}
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={11} className="text-right font-bold uppercase">Total geral</TableCell>
                      <TableCell className="text-right font-bold tabular-nums">{formatarQuantidades(totais.quantidades)}</TableCell>
                      <TableCell className="text-right font-bold tabular-nums">{formatarQuantidades(totais.quantidadesAbertas)}</TableCell>
                      {comValor && <TableCell className="text-right font-bold tabular-nums">{formatarMoeda(totais.valorTotal)}</TableCell>}
                      {comValor && <TableCell className="text-right font-bold tabular-nums">{formatarMoeda(rols.reduce((total, rol) => total + rol.valorPago, 0))}</TableCell>}
                      {comValor && <TableCell className="text-right font-bold tabular-nums">{formatarMoeda(totais.valorAberto)}</TableCell>}
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
            </>
          )}</>}
        </div>

        {(!embedded || onOpenAgenda) && <footer>
          {onOpenAgenda && <Button type="button" variant="outline" onClick={abrirAgenda}>Abrir agenda completa</Button>}
          {!embedded && <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>}
        </footer>}
      </>
  );
  return embedded ? <div className="min-w-0">{conteudo}</div> : <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="pdv-compact-dialog pdv-day-dialog">{conteudo}</DialogContent></Dialog>;
}

function Resumo({ titulo, valor, destaque = false }: { titulo: string; valor: string; destaque?: boolean }) {
  return (
    <article className="rounded-lg border bg-card px-2.5 py-2">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{titulo}</p>
      <p className={destaque ? "mt-0.5 text-base font-bold text-primary" : "mt-0.5 text-base font-bold"}>{valor}</p>
    </article>
  );
}
