import assert from "node:assert/strict";
import test from "node:test";
import {
  agruparListaDia,
  calcularTotaisListaDia,
  correspondeSituacaoListaDia,
  criarLinhaListaDia,
  formatarQuantidades,
  usaPeriodoDePrevisao,
  type ListaDiaRolOrigem,
} from "../src/lib/listaDiaRols.ts";

function criarRol(overrides: Partial<ListaDiaRolOrigem> = {}): ListaDiaRolOrigem {
  return {
    id: "rol-1",
    numero: "2026-000001",
    status: "lavagem",
    status_logistica: "nao_iniciada",
    status_pagamento: "pendente",
    data_retirada: "2026-11-18",
    data_previsao_entrega: "2026-11-20",
    valor_total: 100,
    valor_pago: 20,
    cliente: { id: "cliente-1", razao_social: "Cliente de teste", telefone: "11999999999" },
    itens: [
      { quantidade: 5, quantidade_entregue: 2 },
      { quantidade: 3, quantidade_entregue: 0 },
    ],
    ...overrides,
  };
}

test("deriva peças e valores em aberto a partir dos dados reais do ROL", () => {
  const rol = criarLinhaListaDia(criarRol());

  assert.equal(rol.totalPecas, 8);
  assert.equal(rol.pecasAbertas, 6);
  assert.equal(rol.valorTotal, 100);
  assert.equal(rol.valorAberto, 80);
  assert.equal(correspondeSituacaoListaDia(rol, "receber"), true);
  assert.equal(correspondeSituacaoListaDia(rol, "pecas_a_devolver"), true);
});

test("não reporta peça aberta quando o ROL foi entregue mesmo se o legado não atualizou o item", () => {
  const rol = criarLinhaListaDia(criarRol({ status: "entregue", status_logistica: "entregue", valor_pago: 100 }));

  assert.equal(rol.pecasAbertas, 0);
  assert.equal(rol.valorAberto, 0);
  assert.equal(correspondeSituacaoListaDia(rol, "receber_ou_devolver"), false);
});

test("agrupa por entrada nos relatórios operacionais e por cliente no extrato", () => {
  const primeiro = criarLinhaListaDia(criarRol());
  const segundo = criarLinhaListaDia(criarRol({
    id: "rol-2",
    numero: "2026-000002",
    data_retirada: "2026-11-19",
    cliente: { id: "cliente-1", razao_social: "Cliente de teste", telefone: null },
  }));

  assert.equal(agruparListaDia([primeiro, segundo], "entrada").length, 2);
  assert.equal(agruparListaDia([primeiro, segundo], "extrato").length, 1);
  assert.deepEqual(calcularTotaisListaDia([primeiro, segundo]), {
    rols: 2,
    pecas: 16,
    pecasAbertas: 12,
    quantidades: { "unidade não informada": 16 },
    quantidadesAbertas: { "unidade não informada": 12 },
    valorTotal: 200,
    valorAberto: 160,
  });
});

test("separa peças, unidades e medidas em totais e quantidades abertas", () => {
  const linha = criarLinhaListaDia(criarRol({ itens: [
    { quantidade: 16, quantidade_entregue: 3, produto: { unidade: "peça" } },
    { quantidade: 1, quantidade_entregue: 0, produto: { unidade: "un" } },
    { quantidade: 2.5, quantidade_entregue: 0.5, produto: { unidade: "kg" } },
    { quantidade: 3, quantidade_entregue: 0, produto: { unidade: "m²" } },
  ] }));
  assert.deepEqual(linha.quantidades, { "peça": 16, unidade: 1, kg: 2.5, "m²": 3 });
  assert.deepEqual(linha.quantidadesAbertas, { "peça": 13, unidade: 1, kg: 2, "m²": 3 });
  assert.match(formatarQuantidades(linha.quantidades), /16 peças/);
  assert.match(formatarQuantidades(linha.quantidades), /1 unidade/);
  assert.equal(agruparListaDia([linha], "entrada")[0].quantidades.kg, 2.5);
  assert.equal(calcularTotaisListaDia([linha]).quantidades["m²"], 3);
});

test("usa a previsão apenas nos relatórios cujo fluxo depende da entrega", () => {
  assert.equal(usaPeriodoDePrevisao("entrada"), false);
  assert.equal(usaPeriodoDePrevisao("cliente"), false);
  assert.equal(usaPeriodoDePrevisao("previsao"), true);
  assert.equal(usaPeriodoDePrevisao("entrega"), true);
  assert.equal(usaPeriodoDePrevisao("passadoria"), true);
  assert.equal(usaPeriodoDePrevisao("coleta"), true);
  assert.equal(usaPeriodoDePrevisao("delivery_previsto"), true);
  assert.equal(usaPeriodoDePrevisao("delivery_realizado"), false);
});

test("preserva data efetiva, atendente, pagamento e endereço do atendimento", () => {
  const rol = criarLinhaListaDia(criarRol({
    data_previsao_entrega: "2026-11-20",
    data_entrega: "2026-11-22",
    atendente_nome: "Funcionário de teste",
    entrega_modalidade: "entrega",
    endereco_atendimento_snapshot: { logradouro: "Rua de teste", numero: "10", bairro: "Centro", cidade: "São Paulo", uf: "SP" },
  }));
  assert.equal(rol.dataPrevisao, "2026-11-20");
  assert.equal(rol.dataEntrega, "2026-11-22");
  assert.equal(rol.atendenteNome, "Funcionário de teste");
  assert.equal(rol.valorPago, 20);
  assert.equal(rol.valorAberto, 80);
  assert.equal(rol.endereco, "Rua de teste, 10, Centro, São Paulo, SP");
});
