import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createSupplierDirectoryService } from '../src/supplier-directory-service.mjs';
import { createApiServer } from '../src/http.mjs';
import { loadConfig } from '../src/config.mjs';

const tenantId = '00000000-0000-4000-8000-000000000001';
const actor = '00000000-0000-4000-8000-000000000002';
const input = { tenantId, area: 'industrial', term: 'teste', page: 1, accessToken: 'signed' };
const ok = { api: true, clone: true, rls: true, actor: true, tenant: true, module: true, area: true };
function setup(security = ok, items = []) {
  const calls = [];
  const authService = { authenticate: async (token, callback, options) => {
    assert.equal(token, 'signed'); assert.deepEqual(options, { readOnly: true });
    return callback({ account: { id: actor }, client: { query: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.startsWith('set local')) return { rows: [] };
      if (sql.includes('as owner_ok')) return { rows: [{ owner_ok: true, bad: '0' }] };
      if (sql.includes('as clone')) return { rows: [security] };
      return { rows: items };
    } } });
  } };
  return { service: createSupplierDirectoryService({ authService }), authService, calls };
}

test('rejeita parâmetros inválidos e tokens ausentes antes da consulta', async () => {
  const { service, calls } = setup();
  for (const delta of [{ tenantId: 'bad' }, { area: 'residencial' }, { term: 'a\0' }, { term: 'x'.repeat(81) }, { page: 0 }, { page: 401 }, { extra: true }])
    await assert.rejects(service.search({ ...input, ...delta }), e => e.status === 400);
  await assert.rejects(service.search({ ...input, accessToken: '' }), e => e.status === 401);
  assert.equal(calls.length, 0);
});

test('nega identidade, empresa, módulo e área; bloqueia clone, papel e RLS inseguros', async () => {
  for (const field of ['actor', 'tenant', 'module', 'area', 'api', 'clone', 'rls']) {
    const { service, calls } = setup({ ...ok, [field]: false });
    await assert.rejects(service.search(input), e => e.status === (['api', 'clone', 'rls'].includes(field) ? 503 : 403));
    assert.equal(calls.length, 3);
  }
});

test('consulta limitada, parametrizada e com predicados de segurança no comando de dados', async () => {
  const rows = Array.from({ length: 26 }, (_, i) => ({ id: String(i), nome: 'teste' }));
  const { service, calls } = setup(ok, rows);
  const result = await service.search({ ...input, term: '%_\\', page: 2 });
  assert.equal(result.items.length, 25); assert.equal(result.hasNext, true); assert.equal(result.page, 2);
  const data = calls.at(-1);
  assert.match(data.sql, /f\.tenant_id=\$1::uuid/); assert.match(data.sql, /private\.can_access_area/);
  assert.match(data.sql, /private\.has_any_module_access/); assert.match(data.sql, /strpos/);
  assert.deepEqual(data.values, [tenantId, actor, 'industrial', '%_\\', 25]);
});

test('configuração desliga por padrão e impede habilitação fora de DEV', () => {
  const env = { ANJOLAV_APP_ENV: 'development', APP_ORIGIN: 'https://dev.example.test',
    DATABASE_URL: 'postgresql://user:password@database:5432/local', JWT_ACCESS_SECRET: 'j'.repeat(48),
    AUTH_TOKEN_PEPPER: 'a'.repeat(48), REFRESH_TOKEN_PEPPER: 'r'.repeat(48), MFA_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64') };
  assert.equal(loadConfig(env).supplierDirectoryEnabled, false);
  assert.equal(loadConfig({ ...env, ANJOLAV_SUPPLIER_DIRECTORY_ENABLED: 'true' }).supplierDirectoryEnabled, true);
  for (const app of ['test', 'production']) assert.throws(() => loadConfig({ ...env, ANJOLAV_APP_ENV: app, ANJOLAV_SUPPLIER_DIRECTORY_ENABLED: 'true' }), /exclusiva de development/);
});

test('rota integrada respeita flag, origem, autenticação e campos', async () => {
  const { authService, service } = setup();
  const config = { corsOrigins: new Set(['http://localhost:5173']), requestBodyLimitBytes: 8192, requestTimeoutMs: 5000, trustProxy: false };
  const logger = { info() {}, error() {} };
  const enabled = createApiServer({ auth: authService, suppliers: service, config, logger });
  const disabled = createApiServer({ auth: authService, config, logger });
  async function request(server, path, data, headers = {}, method = 'POST') {
    const req = Readable.from([Buffer.from(JSON.stringify(data))]);
    req.setTimeout = () => {};
    Object.assign(req, { url: path, method, socket: { remoteAddress: '127.0.0.1' }, headers: { 'content-type': 'application/json', ...headers } });
    return new Promise(resolve => {
      const response = { headers: {}, setHeader(k, v) { this.headers[k] = v; },
        writeHead(status, h = {}) { this.statusCode = status; Object.assign(this.headers, h); },
        end(body) { this.writableEnded = true; resolve({ status: this.statusCode, headers: this.headers, body: body ? JSON.parse(body) : null }); } };
      server.emit('request', req, response);
    });
  }
  const body = { tenantId, area: 'industrial', term: '', page: 1 };
  const post = (server, data, headers) => request(server, '/v1/suppliers/search', data, headers);
  assert.equal((await post(disabled, body, { authorization: 'Bearer signed' })).status, 404);
  assert.equal((await post(enabled, body, { origin: 'https://not-allowed.test' })).status, 403);
  assert.equal((await post(enabled, body)).status, 401);
  assert.equal((await post(enabled, input, { authorization: 'Bearer signed' })).status, 400);
  assert.equal((await request(enabled, '/v1/suppliers/search', body, { authorization: 'Bearer signed' }, 'GET')).status, 404);
  const res = await post(enabled, body, { authorization: 'Bearer signed', origin: 'http://localhost:5173' });
  assert.equal(res.status, 200); assert.equal(res.headers['cache-control'], 'no-store');
  assert.deepEqual(res.body, { data: { items: [], page: 1, hasNext: false } });
});
