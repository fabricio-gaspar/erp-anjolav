import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { createApiServer } from '../src/http.mjs';
import { createFileService, physicalKey } from '../src/file-service.mjs';

test('leitura exige sessão e vincula o arquivo autorizado ao objeto físico', async () => {
  const tenantId = '00000000-0000-4000-8000-000000000001';
  const accountId = '00000000-0000-4000-8000-000000000002';
  const objectId = '00000000-0000-4000-8000-000000000003';
  const bucket = 'order-attachments';
  const path = `${tenantId}/00000000-0000-4000-8000-000000000004/avaria/00000000-0000-4000-8000-000000000005.jpg`;
  const reads = [];
  const contents = Buffer.from('arquivo ficticio');
  const catalog = { lookup: () => ({ objectVersion: 'versao-1', sizeBytes: contents.length, sha256: createHash('sha256').update(contents).digest('hex') }) };
  const auth = { async authenticate(token, cb, options) {
    assert.equal(token, 'session-ficticia');
    assert.deepEqual(options, { readOnly: true });
    return cb({ account: { id: accountId }, client: { async query(sql, params) {
      assert.match(sql, /private\.anjolav_lock_authorized_file/);
      assert.deepEqual(params, [bucket, path, accountId]);
      return { rows: [{ object_id: objectId, tenant_id: tenantId, bucket_id: bucket, name: path, object_version: 'versao-1', size_bytes: String(contents.length) }] };
    } } });
  } };
  const files = createFileService({ authService: auth, catalog, objectStore: { async read(key) {
    reads.push(key); return contents;
  } } });
  const config = { cookieSecure: false, corsOrigins: new Set(), requestBodyLimitBytes: 4096, requestTimeoutMs: 5000, trustProxy: false };
  const server = createApiServer({ auth: {}, files, config, pool: {}, logger: { info() {}, error() {} } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/v1/files/read`;
    const data = JSON.stringify({ bucket, path });
    const noSession = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: data });
    assert.equal(noSession.status, 401);
    const invalid = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer session-ficticia' }, body: JSON.stringify({ bucket, path, objectId }) });
    assert.equal(invalid.status, 400);
    const success = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer session-ficticia' }, body: data });
    assert.equal(success.status, 200);
    assert.equal(success.headers.get('content-type'), 'application/octet-stream');
    assert.match(success.headers.get('cache-control'), /no-store/);
    assert.equal(await success.text(), 'arquivo ficticio');
    assert.deepEqual(reads, [physicalKey({ objectId, tenantId, bucket, path })]);
  } finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
});

test('ausência da linha autorizada bloqueada não acessa o arquivo físico', async () => {
  const tenant = '00000000-0000-4000-8000-000000000001';
  const account = '00000000-0000-4000-8000-000000000002';
  const path = `${tenant}/00000000-0000-4000-8000-000000000004/avaria/00000000-0000-4000-8000-000000000005.jpg`;
  let reads = 0;
  const files = createFileService({
    authService: { authenticate: async (_token, cb) => cb({ account: { id: account }, client: { query: async () => ({ rows: [] }) } }) },
    catalog: { lookup: () => null },
    objectStore: { read: async () => { reads++; return Buffer.from('nao permitido'); } },
  });
  await assert.rejects(files.read({ accessToken: 'session-ficticia', bucket: 'order-attachments', path }), { code: 'storage_access_denied' });
  assert.equal(reads, 0);
});

test('versão divergente bloqueia leitura e conteúdo divergente não é retornado', async () => {
  const tenantId = '00000000-0000-4000-8000-000000000001';
  const accountId = '00000000-0000-4000-8000-000000000002';
  const objectId = '00000000-0000-4000-8000-000000000003';
  const bucket = 'order-attachments';
  const path = `${tenantId}/00000000-0000-4000-8000-000000000004/avaria/00000000-0000-4000-8000-000000000005.jpg`;
  let version = 'alterada', reads = 0;
  const files = createFileService({
    authService: { authenticate: async (_token, cb) => cb({ account: { id: accountId }, client: { query: async () => ({ rows: [{ object_id: objectId, tenant_id: tenantId, bucket_id: bucket, name: path, object_version: version, size_bytes: '4' }] }) } }) },
    catalog: { lookup: () => ({ objectVersion: 'original', sizeBytes: 4, sha256: createHash('sha256').update('bom!').digest('hex') }) },
    objectStore: { read: async () => { reads++; return Buffer.from('mau!'); } },
  });
  const input = { accessToken: 'session-ficticia', bucket, path };
  await assert.rejects(files.read(input), { code: 'storage_access_denied' });
  assert.equal(reads, 0);
  version = 'original';
  await assert.rejects(files.read(input), { code: 'private_file_integrity' });
  assert.equal(reads, 1);
});
