import test from "node:test";
import assert from "node:assert/strict";
import { createDevAttachmentService } from "../src/dev-attachment-service.mjs";

const reachedAuth = new Error("authentication reached");
const service = createDevAttachmentService({ authService: { authenticate() { throw reachedAuth; } } });
const input = {
  accessToken: "test", tenantId: "11111111-1111-4111-8111-111111111111",
  orderId: "22222222-2222-4222-8222-222222222222", requestId: "33333333-3333-4333-8333-333333333333",
  category: "documento", contentType: "application/pdf", data: Buffer.from("%PDF-test").toString("base64"),
};

test("nomes de anexos rejeitam caracteres de controle e separadores de caminho", async () => {
  for (const char of [...Array.from({ length: 32 }, (_, code) => String.fromCharCode(code)), "\x7f", "/", "\\"]) {
    await assert.rejects(service.upload({ ...input, filename: `a${char}b.pdf` }), { code: "invalid_attachment" });
  }
  for (const filename of ["", " arquivo.pdf", "arquivo.pdf ", "a".repeat(181)]) {
    await assert.rejects(service.upload({ ...input, filename }), { code: "invalid_attachment" });
  }
  for (const filename of ["arquivo.pdf", "peça-😀.pdf", "a".repeat(180)]) {
    await assert.rejects(service.upload({ ...input, filename }), error => error === reachedAuth);
  }
});
