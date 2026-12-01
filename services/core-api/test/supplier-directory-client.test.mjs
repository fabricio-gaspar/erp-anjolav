import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreSupplierDirectoryClient } from '../../../src/lib/coreSupplierDirectoryClient.ts';

const tenantId = '00000000-0000-4000-8000-000000000001';
const row = { id: '00000000-0000-4000-8000-000000000002', nome: 'Loja', categoria: null, telefone: null, email: null, ativo: true };
const input = { tenantId, area: 'industrial', term: '', page: 1 };

test('cliente usa token em memória, valida resposta e não envia cookies', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'http://localhost:8080/v1/suppliers/search');
      assert.equal(options.headers.Authorization, 'Bearer fake');
      assert.equal(options.credentials, 'omit'); assert.equal(options.cache, 'no-store');
      assert.deepEqual(JSON.parse(options.body), input);
      return new Response(JSON.stringify({ data: { items: [row], page: 1, hasNext: false } }), { status: 200 });
    };
    const client = createCoreSupplierDirectoryClient('http://localhost:8080', { getAccessToken: () => 'fake' });
    assert.deepEqual(await client.search(input), { items: [row], page: 1, hasNext: false });
    globalThis.fetch = async () => new Response(JSON.stringify({ data: { items: [{ ...row, id: 'not-a-uuid' }], page: 1, hasNext: false } }), { status: 200 });
    await assert.rejects(client.search(input), /Resposta inválida/);
    globalThis.fetch = async () => new Response('{}', { status: 401 });
    await assert.rejects(client.search(input), e => e.status === 401);
    await assert.rejects(createCoreSupplierDirectoryClient('http://localhost:8080', { getAccessToken: () => null }).search(input), e => e.status === 401);
    assert.throws(() => createCoreSupplierDirectoryClient('http://remote.invalid', { getAccessToken: () => 'fake' }));
  } finally { globalThis.fetch = original; }
});
