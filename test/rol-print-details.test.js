import assert from "node:assert/strict";
import { test } from "node:test";
import { formatRolItemDetails, getRolItemOperation } from "../src/lib/rolItemDetails.ts";
import { generateROLHTMLWithData, generateROLDisponibilidadeHTMLWithData } from "../src/lib/rolPrint.ts";

test("entry and availability receipts show all item details and ROL notes safely", () => {
  const details = formatRolItemDetails({ cor_item: "Azul", marca_item: "Marca", avarias: "Mancha <gola>", observacoes: "Lacre 123\nÚltima informação" });
  const data = {
    numero: "2026-000001", clienteNome: "Cliente teste", valorTotal: 100, dataEmissao: new Date("2026-11-26T12:00:00Z"),
    observacoes: "Embalar separado\nNão dobrar", itens: [{ nome: "Tapete", quantidade: 1, precoUnitario: 100, subtotal: 100, detalhes: details }],
  };
  for (const html of [generateROLHTMLWithData({}, data), generateROLDisponibilidadeHTMLWithData({}, data)]) {
    for (const expected of ["Cor: Azul", "Marca: Marca", "Mancha &lt;gola&gt;", "Lacre 123", "Última informação", "Embalar separado", "Não dobrar"]) {
      assert.ok(html.includes(expected), `missing ${expected}`);
    }
    assert.match(html, /white-space:\s*pre-wrap/);
  }
});

test("prints the saved service operation and actual entry and promised dates", () => {
  const raw = "Cor extra · Operação: lavagem_passadoria · Complemento: cuidado";
  const operation = getRolItemOperation(raw);
  const details = formatRolItemDetails({ observacoes: raw });
  const data = {
    numero: "42", clienteNome: "Teste", valorTotal: 25,
    dataEmissao: new Date(2026, 10, 26, 10), dataEntrada: new Date(2026, 10, 24, 12), previsaoEntrega: new Date(2026, 10, 30, 12),
    itens: [{ nome: "Camisa", quantidade: 1, precoUnitario: 25, subtotal: 25, detalhes: details, operacao: operation }],
  };
  for (const html of [generateROLHTMLWithData({ previsaoEntrega: false }, data), generateROLDisponibilidadeHTMLWithData({}, data)]) {
    assert.ok(html.includes("24/11/2026"));
    assert.ok(html.includes("30/11/2026"));
    assert.ok(html.includes("Operação: Lavagem + Passadoria"));
    assert.doesNotMatch(html, /Operação: Não informada/);
  }
  assert.match(generateROLHTMLWithData({}, data), /class="item-operation">L\/P/);
  for (const [rawOperation, short] of [["lavagem", "L"], ["passadoria", "P"], ["secagem", "S"], ["servico", "Serv."]]) {
    assert.equal(getRolItemOperation(`Operação: ${rawOperation}`)?.short, short);
  }
});

test("does not invent missing service operation or delivery date", () => {
  const data = { numero: "1", clienteNome: "Teste", valorTotal: 0, dataEmissao: new Date(2026, 10, 26), itens: [{ nome: "Peça", quantidade: 1, precoUnitario: 0, subtotal: 0 }] };
  const html = generateROLHTMLWithData({}, data);
  assert.match(html, /Operação: Não informada/);
  assert.match(html, /Previsão de entrega:<\/strong> Não informada/);
  assert.equal(getRolItemOperation("Operação: domestico"), null);
});
