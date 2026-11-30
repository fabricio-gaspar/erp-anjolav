import assert from "node:assert/strict";
import { chmod, link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createObjectStore } from "../src/object-store.mjs";

async function fixture(t, options = {}) {
  const base = await mkdtemp(path.join(await realpath(os.tmpdir()), "anjolav-store-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const directory = path.join(base, "objects");
  await mkdir(directory, { mode: 0o700 });
  const store = await createObjectStore({ directory, ...options });
  return { base, directory, store };
}

test("armazena bytes, substitui, mantém arquivos privados e exclui", async (t) => {
  const { directory, store } = await fixture(t);
  const first = Buffer.from([0, 1, 255, 13]);
  await store.write("doc_123-a", first);
  assert.deepEqual(await store.read("doc_123-a"), first);
  assert.equal((await lstat(path.join(directory, "doc_123-a"))).mode & 0o077, 0);
  await store.write("doc_123-a", Buffer.from("novo"));
  assert.equal((await store.read("doc_123-a")).toString(), "novo");
  assert.deepEqual(await readdir(directory), ["doc_123-a"]);
  assert.equal(await store.delete("doc_123-a"), true);
  assert.equal(await store.delete("doc_123-a"), false);
  await assert.rejects(store.read("doc_123-a"), { code: "ENOENT" });
});

test("rejeita identificadores com traversal, separadores e formatos ambíguos em todas as operações", async (t) => {
  const { base, store } = await fixture(t);
  const invalidIds = ["", ".", "..", "../outside", "a/../outside", "/etc/passwd", "a\\b", ".tmp-x", "UPPER", "á", "x\0z", "a".repeat(129), 123, null];
  for (const id of invalidIds) {
    await assert.rejects(store.read(id), { code: "OBJECT_STORE_INVALID" });
    await assert.rejects(store.write(id, Buffer.from("x")), { code: "OBJECT_STORE_INVALID" });
    await assert.rejects(store.delete(id), { code: "OBJECT_STORE_INVALID" });
  }
  assert.deepEqual(await readdir(base), ["objects"]);
});

test("recusa links simbólicos, diretórios e hard links como objetos", async (t) => {
  const { base, directory, store } = await fixture(t);
  const outside = path.join(base, "outside");
  await writeFile(outside, "segredo");
  await symlink(outside, path.join(directory, "sym"));
  await symlink(path.join(base, "missing"), path.join(directory, "broken"));
  await mkdir(path.join(directory, "folder"));
  await link(outside, path.join(directory, "hard"));
  for (const id of ["sym", "broken", "folder", "hard"]) {
    await assert.rejects(store.read(id));
    await assert.rejects(store.write(id, Buffer.from("ataque")));
    await assert.rejects(store.delete(id));
  }
  assert.equal(await readFile(outside, "utf8"), "segredo");
  assert.deepEqual((await readdir(directory)).sort(), ["broken", "folder", "hard", "sym"]);
});

test("valida diretório privado, dono, caminho absoluto e componentes simbólicos", async (t) => {
  const { base, directory } = await fixture(t);
  await assert.rejects(createObjectStore({ directory: "relative" }), { code: "OBJECT_STORE_INVALID" });
  await chmod(directory, 0o755);
  await assert.rejects(createObjectStore({ directory }), { code: "OBJECT_STORE_INVALID" });
  await chmod(directory, 0o700);
  const alias = path.join(base, "alias");
  await symlink(directory, alias);
  await assert.rejects(createObjectStore({ directory: alias }), { code: "OBJECT_STORE_INVALID" });
  const inside = path.join(directory, "inside");
  await mkdir(inside, { mode: 0o700 });
  await assert.rejects(createObjectStore({ directory: path.join(alias, "inside") }), { code: "OBJECT_STORE_INVALID" });
  await assert.rejects(createObjectStore({ directory, maxObjectBytes: -1 }), { code: "OBJECT_STORE_INVALID" });
});

test("detecta substituição do diretório ou mudança de permissões após inicialização", async (t) => {
  const { base, directory, store } = await fixture(t);
  await chmod(directory, 0o755);
  await assert.rejects(store.write("x", Buffer.alloc(0)), { code: "OBJECT_STORE_INVALID" });
  await chmod(directory, 0o700);
  await rename(directory, path.join(base, "old"));
  await mkdir(directory, { mode: 0o700 });
  await assert.rejects(store.read("x"), { code: "OBJECT_STORE_INVALID" });
  await assert.rejects(store.delete("x"), { code: "OBJECT_STORE_INVALID" });
});

test("aplica limite de tamanho à escrita e leitura sem substituir dados existentes", async (t) => {
  const { directory, store } = await fixture(t, { maxObjectBytes: 4 });
  await store.write("x", Buffer.from("1234"));
  await assert.rejects(store.write("x", Buffer.from("12345")), { code: "OBJECT_STORE_INVALID" });
  await assert.rejects(store.write("x", "texto"), { code: "OBJECT_STORE_INVALID" });
  assert.equal((await store.read("x")).toString(), "1234");
  await writeFile(path.join(directory, "large"), "12345");
  await assert.rejects(store.read("large"), { code: "OBJECT_STORE_INVALID" });
  assert.deepEqual((await readdir(directory)).sort(), ["large", "x"]);
});

test("leituras durante substituições concorrentes observam somente valores completos", async (t) => {
  const { directory, store } = await fixture(t);
  const a = Buffer.alloc(256 * 1024, 0x41);
  const b = Buffer.alloc(256 * 1024, 0x42);
  await store.write("x", a);
  await Promise.all([
    (async () => { for (let i = 0; i < 30; i++) await store.write("x", i % 2 ? a : b); })(),
    ...Array.from({ length: 3 }, async () => {
      for (let i = 0; i < 60; i++) {
        const value = await store.read("x");
        assert.ok(value.equals(a) || value.equals(b));
      }
    }),
  ]);
  assert.deepEqual(await readdir(directory), ["x"]);
});
