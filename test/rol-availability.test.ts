import assert from "node:assert/strict";
import test from "node:test";
import { readyOrdersById } from "../src/lib/rolAvailability.ts";

test("uma peça posicionada não libera aviso enquanto outra do mesmo ROL está pendente", () => {
  const items = [
    { ordemId: "rol-a", disponivel: true },
    { ordemId: "rol-a", disponivel: false },
    { ordemId: "rol-b", disponivel: true },
  ];
  assert.equal(readyOrdersById(items).get("rol-a"), false);
  assert.equal(readyOrdersById(items).get("rol-b"), true);
  assert.equal(readyOrdersById(items).has("rol-inexistente"), false);
  items[1].disponivel = true;
  assert.equal(readyOrdersById(items).get("rol-a"), true);
});
