export function ResumoConfiguracao({ itens }: { itens: { rotulo: string; valor: number }[] }) {
  return <dl className="settings-metrics">
    {itens.map(({ rotulo, valor }) => <div key={rotulo}><dt>{rotulo}</dt><dd>{valor.toLocaleString("pt-BR")}</dd></div>)}
  </dl>;
}
