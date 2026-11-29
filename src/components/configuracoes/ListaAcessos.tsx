import { useState } from "react";
import { FileDown, KeyRound, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/lib/csvExport";
import type { Funcionario } from "@/hooks/useFuncionarios";

interface Props {
  registros: Funcionario[];
  empresa: string;
  editar: (pessoa: Funcionario) => void;
  alterarSenha: (pessoa: Funcionario) => void;
}

export function ListaAcessos({ registros, empresa, editar, alterarSenha }: Props) {
  const [marcados, setMarcados] = useState<Map<string, Funcionario>>(new Map());
  const todos = registros.length > 0 && registros.every(p => marcados.has(p.id));
  function marcar(pessoas: Funcionario[], incluir: boolean) {
    setMarcados(antes => {
      const depois = new Map(antes);
      for (const pessoa of pessoas) {
        if (incluir) depois.set(pessoa.id, pessoa);
        else depois.delete(pessoa.id);
      }
      return depois;
    });
  }
  return <section className="access-directory" aria-label="Lista de acessos">
    <div className="access-bulk"><label><input type="checkbox" checked={todos} onChange={e => marcar(registros, e.target.checked)} /> Marcar página</label>
      <span aria-live="polite">{marcados.size} selecionados</span>
      <Button size="sm" variant="outline" disabled={!marcados.size} onClick={() => downloadCsv("usuarios-selecionados.csv", [...marcados.values()], [
        { header: "Usuário", value: p => p.nome }, { header: "Login", value: p => p.login },
        { header: "E-mail", value: p => p.email }, { header: "Cargo", value: p => p.cargo },
        { header: "Empresa", value: () => empresa },
      ])}><FileDown size={16}/>Exportar seleção</Button></div>
    <table><thead><tr>{["Seleção","Usuário","E-mail","Cargo","Empresa","Situação","Ações"].map(label => <th key={label}>{label}</th>)}</tr></thead>
    <tbody>{registros.map(p => <tr key={p.id} data-selected={marcados.has(p.id)}>
      <td><input type="checkbox" aria-label={"Selecionar " + p.nome} checked={marcados.has(p.id)} onChange={e => marcar([p], e.target.checked)} /></td>
      <td><div className="access-person"><span aria-hidden="true">{p.nome.split(/\s+/).filter(Boolean).slice(0,2).map(v=>v[0]).join("")}</span><div><strong>{p.nome}</strong><small>{p.login}</small></div></div></td>
      <td data-label="E-mail">{p.email || "Sem e-mail"}</td><td data-label="Cargo"><span className="access-role">{p.cargo || "Sem cargo"}</span></td>
      <td data-label="Empresa">{empresa}</td><td data-label="Situação"><span className="access-status" data-active={p.ativo}>{p.ativo ? p.user_id ? "Ativo" : "Sem acesso vinculado" : "Arquivado"}</span></td>
      <td><div className="access-actions"><Button variant="ghost" size="icon" aria-label={"Editar " + p.nome} onClick={() => editar(p)}><Pencil size={16}/></Button>
      {p.user_id && <Button variant="ghost" size="icon" aria-label={"Alterar senha de " + p.nome} onClick={() => alterarSenha(p)}><KeyRound size={16}/></Button>}</div></td>
    </tr>)}</tbody></table>
  </section>;
}
