import { lazy, Suspense, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { AppLayout } from "@/components/layout/AppLayout";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Settings, Search, ChevronRight, Zap, Activity, ArrowLeftRight, Bell, Cloud, Database, History, LockKeyhole, ShieldCheck, Trash2, UsersRound,
  Banknote, Building2, Car, CreditCard, FileText, FolderTree, Gauge, Gift, Image as ImageIcon,
  MapPin, MessageSquare, Monitor, Palette, Printer, Receipt, ShoppingBasket, SlidersHorizontal,
  Tag, Truck, UserCheck, UserRound, Wallet,
} from "lucide-react";
import "@/styles/admin-settings.css";

const CatalogoIntegracoes = lazy(() => import("@/components/configuracoes/CatalogoIntegracoes").then(module => ({ default: module.CatalogoIntegracoes })));
const ConfiguracoesMotoristas = lazy(() => import("@/components/configuracoes/ConfiguracoesEquipe").then(module => ({ default: module.ConfiguracoesMotoristas })));
const ConfiguracoesVeiculos = lazy(() => import("@/components/configuracoes/ConfiguracoesEquipe").then(module => ({ default: module.ConfiguracoesVeiculos })));
const BeneficiosCatalogoTab = lazy(() => import("@/components/configuracoes/BeneficiosCatalogoTab").then(module => ({ default: module.BeneficiosCatalogoTab })));
const ConfiguracoesROL = lazy(() => import("@/components/configuracoes/ConfiguracoesROL").then(module => ({ default: module.ConfiguracoesROL })));
const ConfiguracoesEtiquetas = lazy(() => import("@/components/configuracoes/ConfiguracoesEtiquetas").then(module => ({ default: module.ConfiguracoesEtiquetas })));
const ConfiguracoesFiscal = lazy(() => import("@/components/configuracoes/ConfiguracoesFiscal").then(module => ({ default: module.ConfiguracoesFiscal })));
const ConfiguracoesGeral = lazy(() => import("@/components/configuracoes/ConfiguracoesGeral").then(module => ({ default: module.ConfiguracoesGeral })));
const ConfiguracoesCategorias = lazy(() => import("@/components/configuracoes/ConfiguracoesCategorias").then(module => ({ default: module.ConfiguracoesCategorias })));
const ConfiguracoesCentrosCusto = lazy(() => import("@/components/configuracoes/ConfiguracoesCentrosCusto").then(module => ({ default: module.ConfiguracoesCentrosCusto })));
const ConfiguracoesFidelidade = lazy(() => import("@/components/configuracoes/ConfiguracoesFidelidade").then(module => ({ default: module.ConfiguracoesFidelidade })));
const ConfiguracoesCapacidadePdv = lazy(() => import("@/components/configuracoes/ConfiguracoesCapacidadePdv").then(module => ({ default: module.ConfiguracoesCapacidadePdv })));
const ConfiguracoesTemaPdv = lazy(() => import("@/components/configuracoes/ConfiguracoesTemaPdv").then(module => ({ default: module.ConfiguracoesTemaPdv })));
const ConfiguracoesPdvComerciais = lazy(() => import("@/components/configuracoes/ConfiguracoesPdvComerciais").then(module => ({ default: module.ConfiguracoesPdvComerciais })));
const ConfiguracoesPosicoesPdv = lazy(() => import("@/components/configuracoes/ConfiguracoesPosicoesPdv").then(module => ({ default: module.ConfiguracoesPosicoesPdv })));
const ConfiguracoesCaixa = lazy(() => import("@/components/configuracoes/ConfiguracoesCaixa").then(module => ({ default: module.ConfiguracoesCaixa })));
const ConfiguracoesFaturamento = lazy(() => import("@/components/configuracoes/ConfiguracoesFaturamento").then(module => ({ default: module.ConfiguracoesFaturamento })));

const WhatsAppSettings = lazy(() => import("@/components/configuracoes/ConfiguracoesWhatsApp").then(module => ({ default: module.ConfiguracoesWhatsApp })));
const DataSettings = lazy(() => import("@/components/configuracoes/ConfiguracoesDados").then(module => ({ default: module.ConfiguracoesDados })));
const SelectiveDeletion = lazy(() => import("@/components/configuracoes/ExcluirRegistrosManutencao").then(module => ({ default: module.ExcluirRegistrosManutencao })));
const SystemSettings = lazy(() => import("@/components/configuracoes/ConfiguracoesSistema").then(module => ({ default: module.ConfiguracoesSistema })));
const ConfiguracoesUsuarios = lazy(() => import("@/components/configuracoes/ConfiguracoesEquipe").then(module => ({ default: module.ConfiguracoesUsuarios })));
const ConfiguracoesPermissoes = lazy(() => import("@/components/configuracoes/ConfiguracoesPermissoes").then(module => ({ default: module.ConfiguracoesPermissoes })));
const ConfiguracoesSeguranca = lazy(() => import("@/components/configuracoes/ConfiguracoesSeguranca").then(module => ({ default: module.ConfiguracoesSeguranca })));
const Auditoria = lazy(() => import("@/pages/Auditoria"));

const sections = [
  { value: "empresa", title: "Empresa", icon: Building2, tabs: [
    { value: "geral", label: "Identidade visual", icon: ImageIcon },
    { value: "endereco", label: "Endereço", icon: MapPin },
    { value: "portal-cliente", label: "Portal do cliente", icon: UserRound },
  ] },
  { value: "pdv", title: "Balcão e operações", icon: Monitor, tabs: [
    { value: "regras-pdv", label: "Regras comerciais", icon: SlidersHorizontal },
    { value: "capacidade", label: "Capacidade", icon: Gauge },
    { value: "posicoes-pdv", label: "Posições de peças", icon: MapPin },
    { value: "fidelidade", label: "Fidelidade", icon: Gift },
    { value: "visual-pdv", label: "Visual do PDV", icon: Palette },
  ] },
  { value: "impressao", title: "Impressão", icon: Printer, tabs: [
    { value: "rol", label: "Modelo de ROL", icon: FileText },
    { value: "etiquetas", label: "Etiquetas", icon: Tag },
  ] },
  { value: "equipe-frota", title: "Equipe e frota", icon: Truck, tabs: [
    { value: "motoristas", label: "Motoristas", icon: UserCheck },
    { value: "veiculos", label: "Veículos", icon: Car },
    { value: "funcionarios", label: "Funcionários e folha", icon: UsersRound },
    { value: "beneficios", label: "Benefícios", icon: Gift },
  ] },
  { value: "financeiro", title: "Financeiro", icon: Wallet, tabs: [
    { value: "caixa", label: "Caixa", icon: ShoppingBasket },
    { value: "pagamentos", label: "PIX e banco", icon: CreditCard },
    { value: "categorias", label: "Categorias", icon: FolderTree },
    { value: "centros-custo", label: "Centros de custo", icon: Building2 },
  ] },
  { value: "fiscal", title: "Faturamento e fiscal", icon: Receipt, tabs: [
    { value: "faturamento", label: "Fechamento por período", icon: Banknote },
    { value: "mensagens-cobranca", label: "Mensagens de cobrança", icon: MessageSquare },
    { value: "fiscal", label: "NFS-e", icon: Receipt },
  ] },
  { value: "acessos", title: "Usuários e permissões", icon: UsersRound, tabs: [
    { value: "usuarios", label: "Usuários", icon: UsersRound },
    { value: "permissoes", label: "Permissões por módulo", icon: ShieldCheck },
    { value: "seguranca", label: "Segurança", icon: LockKeyhole },
  ] },
  { value: "comunicacoes", title: "Comunicações", icon: MessageSquare, tabs: [
    { value: "integracoes", label: "Integrações", icon: Cloud },
    { value: "whatsapp", label: "Conexão WhatsApp", icon: MessageSquare },
    { value: "whatsapp-cloud", label: "WhatsApp Cloud API", icon: Cloud },
    { value: "notificacoes", label: "Notificações", icon: Bell },
  ] },
  { value: "manutencao", title: "Banco de dados", icon: Database, tabs: [
    { value: "dados", label: "Limpar entidades", icon: Database },
    { value: "exclusao", label: "Excluir registros", icon: Trash2 },
    { value: "transferencia", label: "Exportar e importar", icon: ArrowLeftRight },
    { value: "historico-exclusoes", label: "Histórico de exclusões", icon: History },
    { value: "sistema", label: "Diagnóstico do sistema", icon: Activity },
  ] },
  { value: "auditoria", title: "Auditoria e diagnóstico", icon: History, tabs: [
    { value: "auditoria", label: "Eventos da empresa", icon: History },
  ] },
] as const;

const settingsPath = "/admin/configuracoes";
const legacySections: Record<string, typeof sections[number]["value"]> = {
  "/admin/permissoes": "acessos",
  "/admin/comunicacoes": "comunicacoes",
  "/admin/manutencao": "manutencao",
  "/admin/auditoria": "auditoria",
  "/central/auditoria": "auditoria",
};

const descriptions = {
  empresa: "Dados da empresa, identidade visual, endereços, temas e portal do cliente.",
  pdv: "Regras comerciais, capacidade diária, posições de peças, fidelidade, PDV e delivery.",
  impressao: "Modelos de ROL e etiquetas, formatos de papel e layout de impressão.",
  "equipe-frota": "Motoristas, veículos, documentos e benefícios da equipe.",
  financeiro: "Caixa, PIX e banco, categorias financeiras e centros de custo.",
  fiscal: "Fechamento por período, limite de ROLs, NFS-e, cobrança e regras fiscais.",
  acessos: "Gerencie usuários, permissões por módulo e segurança de acesso.",
  comunicacoes: "Conexão WhatsApp, Cloud API e notificações do sistema.",
  manutencao: "Inventário, limpeza de registros, exportação e importação de dados.",
  auditoria: "Consulte eventos, alterações e exclusões da empresa.",
};
const keywords: Record<string, string> = {
  motoristas: "CNH habilitação", "posicoes-pdv": "prateleira", faturamento: "boleto fatura",
  "regras-pdv": "taxa entrega delivery expressa", dados: "zerar banco inventário",
  transferencia: "exportar CSV JSON importar", geral: "logotipo cores tema aparência",
  auditoria: "logs registros", etiquetas: "código de barras",
};
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

function SettingsHome() {
  const [query, setQuery] = useState("");
  const term = normalize(query);
  const matches = sections.flatMap(section => section.tabs.filter(tab =>
    normalize([section.title, tab.label, keywords[tab.value]].join(" ")).includes(term)
  ).map(tab => ({ section, tab })));
  return <AppLayout title="Configurações"><main className="settings-home">
    <nav aria-label="Caminho">Administração › Configurações</nav>
    <header><Settings aria-hidden="true"/><div><h1>Central de Configurações</h1><p>Gerencie as configurações gerais do sistema, operação, integrações, segurança e manutenção do AnjoLav.</p></div></header>
    <div className="settings-search"><label><Search aria-hidden="true"/><input type="search" value={query} onChange={e => setQuery(e.target.value)} aria-label="Buscar nas configurações" placeholder="Buscar nas configurações…"/></label><aside><strong>{sections.length} módulos de configuração</strong><small>Ajuste as regras, cadastros, integrações e recursos do sistema.</small></aside></div>
    {term ? <section aria-label="Resultados da busca" className="settings-results">{matches.length ? matches.map(({section, tab}) =>
      <Link key={tab.value} to={'?tab='+tab.value}>{section.title} › {tab.label}</Link>) : <p>Nenhuma configuração encontrada.</p>}</section> :
    <div className="settings-grid">{sections.map(({value,title,icon: Icon,tabs}) =>
      <Link key={value} to={'?tab='+tabs[0].value} className="settings-tile"><Icon aria-hidden="true"/><h2>{title}</h2><p>{descriptions[value]}</p><span>Configurar <ChevronRight size={18}/></span></Link>
    )}</div>}
    <nav className="settings-quick" aria-label="Acesso rápido"><Zap aria-hidden="true"/><strong>Acesso rápido</strong>{[["exclusao","Excluir registros"],["usuarios","Gerenciar usuários"],["rol","Modelos de impressão"],["auditoria","Logs do sistema"]].map(([tab,label])=><Link key={tab} to={'?tab='+tab}>{label}</Link>)}</nav>
  </main></AppLayout>;
}

const Configuracoes = () => {
  const { activeTenant, user } = useAuth();
  const { pathname, hash, state } = useLocation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const tabFromUrl = searchParams.get("tab");
  if (pathname !== settingsPath || tabFromUrl === "equipe") {
    const next = new URLSearchParams(searchParams);
    const oldArea = legacySections[pathname.replace(/\/+$/, "").toLowerCase()];
    const section = sections.find(item => item.value === oldArea);
    if (section) {
      const tab = section.tabs.find(item => item.value === tabFromUrl) ?? section.tabs[0];
      next.set("tab", tab.value);
    } else if (tabFromUrl === "equipe") {
      const teamTab = next.get("equipe");
      next.set("tab", teamTab === "motoristas" || teamTab === "veiculos" || teamTab === "beneficios" ? teamTab : "funcionarios");
      next.delete("equipe");
    }
    return <Navigate replace state={state} to={{ pathname: settingsPath, search: next.toString(), hash }} />;
  }

  if (!tabFromUrl) return <SettingsHome />;

  const activeSection = sections.find(section => section.tabs.some(tab => tab.value === tabFromUrl)) ?? sections[0];
  const activeTab = activeSection.tabs.find(tab => tab.value === tabFromUrl)?.value ?? activeSection.tabs[0].value;

  const selectModule = (value: string) => {
    if (value === activeTab) return;
    const next = new URLSearchParams(searchParams);
    next.set("tab", value);
    navigate({ pathname, search: next.toString(), hash }, { state, preventScrollReset: true });
  };

  const selectSection = (value: string) => {
    const section = sections.find(item => item.value === value);
    if (section && section !== activeSection) selectModule(section.tabs[0].value);
  };

  const renderTabContent = (value: string) => {
    switch (value) {
      case "funcionarios": return <ConfiguracoesUsuarios folha />;
      case "usuarios": return <ConfiguracoesUsuarios />;
      case "permissoes": return <ConfiguracoesPermissoes />;
      case "seguranca": return <ConfiguracoesSeguranca />;
      case "integracoes": return <CatalogoIntegracoes />;
      case "whatsapp": return <WhatsAppSettings />;
      case "whatsapp-cloud": return <ConfiguracoesGeral section="whatsapp-cloud" />;
      case "notificacoes": return <ConfiguracoesGeral section="notificacoes" />;
      case "dados": return <DataSettings />;
      case "transferencia": return <DataSettings transfer />;
      case "historico-exclusoes": return <Auditoria deletionsOnly />;
      case "exclusao": return <SelectiveDeletion />;
      case "sistema": return <SystemSettings />;
      case "auditoria": return <Auditoria />;
      case "motoristas": return <ConfiguracoesMotoristas />;
      case "veiculos": return <ConfiguracoesVeiculos />;
      case "beneficios": return <BeneficiosCatalogoTab />;
      case "endereco": return <ConfiguracoesGeral section="endereco" />;
      case "pagamentos": return <ConfiguracoesGeral section="pagamentos" />;
      case "caixa": return <ConfiguracoesCaixa />;
      case "faturamento": return <ConfiguracoesFaturamento />;
      case "mensagens-cobranca": return <ConfiguracoesGeral section="mensagens-cobranca" />;
      case "rol": return <ConfiguracoesROL />;
      case "capacidade": return <ConfiguracoesCapacidadePdv />;
      case "fidelidade": return <ConfiguracoesFidelidade />;
      case "visual-pdv": return <ConfiguracoesTemaPdv />;
      case "regras-pdv": return <ConfiguracoesPdvComerciais />;
      case "posicoes-pdv": return <ConfiguracoesPosicoesPdv />;
      case "categorias": return <ConfiguracoesCategorias />;
      case "centros-custo": return <ConfiguracoesCentrosCusto />;
      case "etiquetas": return <ConfiguracoesEtiquetas />;
      case "fiscal": return <ConfiguracoesFiscal />;
      case "portal-cliente": return <ConfiguracoesGeral section="portal-cliente" />;
      case "geral": return <ConfiguracoesGeral section="identidade" />;
      default: return null;
    }
  };

  const SectionIcon = activeSection.icon;
  const modulePanel = (value: string) => (
    <Suspense key={`${activeTenant?.id}:${user?.id}:${value}`} fallback={<p role="status" className="py-3 text-sm text-muted-foreground">Carregando configuração…</p>}>
      {renderTabContent(value)}
    </Suspense>
  );

  return (
    <AppLayout title="Configurações">
      <div className="page-shell admin-settings" data-section={activeSection.value}>
        <nav className="settings-crumb" aria-label="Caminho"><Link to={settingsPath}>Configurações</Link><ChevronRight size={14} /><span aria-current="page">{activeSection.title}</span></nav>
        <header className="settings-section-heading"><SectionIcon aria-hidden="true" /><div><h1>{activeSection.title}</h1><p>{descriptions[activeSection.value]}</p></div></header>
        <Tabs value={activeSection.value} onValueChange={selectSection} activationMode="manual">
          {activeSection.value !== "acessos" && <TabsList className="settings-areas" aria-label="Áreas de configuração">
            {sections.map(({ value, title, icon: Icon }) => (
              <TabsTrigger key={value} value={value} className="settings-area">
                <Icon aria-hidden="true" /><span>{title}</span>
              </TabsTrigger>
            ))}
          </TabsList>}
          {sections.map(section => (
            <TabsContent key={section.value} value={section.value} className="settings-area-panel">
              {section.tabs.length === 1 ? (
                <div className="settings-module-panel" data-module={section.tabs[0].value}>
                  {modulePanel(section.tabs[0].value)}
                </div>
              ) : (
                <Tabs value={activeTab} onValueChange={selectModule} activationMode="manual">
                  <TabsList className="settings-modules" aria-label={`Módulos de ${section.title}`}>
                    {section.tabs.map(({ value, label, icon: Icon }) => (
                      <TabsTrigger key={value} value={value} className="settings-module">
                        <Icon aria-hidden="true" />{label}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                  {section.tabs.map(tab => (
                    <TabsContent key={tab.value} value={tab.value} className="settings-module-panel" data-module={tab.value}>
                      {modulePanel(tab.value)}
                    </TabsContent>
                  ))}
                </Tabs>
              )}
            </TabsContent>
          ))}
        </Tabs>
      </div>
    </AppLayout>
  );
};

export default Configuracoes;
