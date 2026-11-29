import { useState } from "react";
import { Link } from "react-router-dom";
import { Cloud, MessageSquare, Receipt, Wallet, Search } from "lucide-react";
import { Input } from "@/components/ui/input";

const providers = [
  { name: "WhatsApp (WA-AKG)", category: "Comunicação", detail: "Conexão da instância, QR Code, teste e fila de entregas.", tab: "whatsapp", icon: MessageSquare },
  { name: "WhatsApp Cloud API", category: "Comunicação", detail: "Configuração da conta e das credenciais da API da Meta.", tab: "whatsapp-cloud", icon: Cloud },
  { name: "NFS-e Nacional", category: "Fiscal", detail: "Emitentes, ambiente fiscal e descrições dos serviços.", tab: "fiscal", icon: Receipt },
  { name: "PIX e banco", category: "Financeiro", detail: "Chave PIX, titular e dados bancários usados na cobrança.", tab: "pagamentos", icon: Wallet },
];

export function CatalogoIntegracoes() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Todas");
  const [list, setList] = useState(false);
  const matches = providers.filter(p => (category === "Todas" || p.category === category) &&
    (p.name + " " + p.detail).toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR")));
  return <section className="integration-directory"><header><h2>Integrações</h2><p>Gerencie os canais de comunicação, a emissão fiscal e os dados de pagamento da empresa.</p></header>
    <div className="integration-toolbar"><label><Search size={16}/><Input type="search" aria-label="Buscar integração" placeholder="Buscar por integração ou serviço…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    {["Todas","Comunicação","Fiscal","Financeiro"].map(c=><button type="button" key={c} aria-pressed={c===category} onClick={()=>setCategory(c)}>{c}</button>)}
    <button type="button" aria-pressed={list} onClick={()=>setList(v=>!v)}>{list?"Exibir cartões":"Exibir lista"}</button></div>
    <div className="integration-cards" data-list={list}>{matches.map(({name,category:label,detail,tab,icon:Icon})=><article key={tab}><Icon aria-hidden="true"/><h3>{name}</h3><small>{label}</small><p>{detail}</p><Link to={"?tab="+tab}>Configurar</Link></article>)}</div>
    {!matches.length && <p role="status">Nenhuma integração encontrada.</p>}
  </section>;
}
