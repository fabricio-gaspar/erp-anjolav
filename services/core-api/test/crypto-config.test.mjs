import assert from "node:assert/strict";
import test from "node:test";
import {
  createJwt,
  createTotpSecret,
  decryptSecret,
  encryptSecret,
  hashPassword,
  verifyJwt,
  verifyPassword,
  verifyTotp,
} from "../src/crypto.mjs";
import { loadConfig } from "../src/config.mjs";

function environment(overrides = {}) {
  return {
    ANJOLAV_APP_ENV: "test",
    APP_ORIGIN: "https://dev.example.test",
    AUTH_TOKEN_PEPPER: "a".repeat(48),
    DATABASE_URL: "postgresql://user:password@database:5432/anjolav_dev",
    JWT_ACCESS_SECRET: "j".repeat(48),
    MFA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    REFRESH_TOKEN_PEPPER: "r".repeat(48),
    ...overrides,
  };
}

test("JWT só valida assinatura, audiência e expiração corretas", () => {
  const secret = "s".repeat(48);
  const token = createJwt({ sub: "9caebeba-3d97-4c1a-b9f8-72935f5d2bb2", aud: "anjolav-api", typ: "access", exp: 1_900_000_000 }, secret);
  const claims = verifyJwt(token, secret, { audience: "anjolav-api", type: "access", now: 1_800_000_000 });
  assert.equal(claims.sub, "9caebeba-3d97-4c1a-b9f8-72935f5d2bb2");
  assert.throws(() => verifyJwt(`${token}x`, secret, { audience: "anjolav-api", type: "access", now: 1_800_000_000 }));
  assert.throws(() => verifyJwt(token, secret, { audience: "other", type: "access", now: 1_800_000_000 }));
});

test("hash de senha scrypt não aceita senha diferente", async () => {
  const encoded = await hashPassword("Senha!MuitoForte2026");
  assert.equal(await verifyPassword("Senha!MuitoForte2026", encoded), true);
  assert.equal(await verifyPassword("Senha!MuitoFraca2026", encoded), false);
});

test("segredo de MFA é cifrado e TOTP não aceita repetição fora da janela", () => {
  const key = Buffer.alloc(32, 9);
  const secret = createTotpSecret();
  const encrypted = encryptSecret(secret, key);
  assert.equal(decryptSecret(encrypted, key), secret);
  assert.equal(verifyTotp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", "287082", { now: 59_000, window: 0 }), 1);
  assert.equal(verifyTotp(secret, "000000", { now: 1_800_000_000_000 }), null);
});

test("configuração recusa cookie seguro em origem HTTP", () => {
  assert.throws(
    () => loadConfig(environment({ APP_ORIGIN: "http://dev.example.test", COOKIE_SECURE: "true" })),
    /COOKIE_SECURE exige APP_ORIGIN HTTPS/,
  );
  const config = loadConfig(environment());
  assert.equal(config.dbPoolMax, 8);
  assert.equal(config.corsOrigins.has("https://dev.example.test"), true);
});

test("consultas financeiras PDV exigem ativação explícita apenas em development", () => {
  assert.equal(loadConfig(environment()).pdvFinancialReadsEnabled, false);
  assert.throws(() => loadConfig(environment({ ANJOLAV_PDV_FINANCIAL_READS_ENABLED: 'true' })), /consultas financeiras/);
  assert.throws(() => loadConfig(environment({ ANJOLAV_APP_ENV: 'production', ANJOLAV_PDV_ENABLED: 'true', ANJOLAV_PDV_FINANCIAL_READS_ENABLED: 'true' })));
  assert.equal(loadConfig(environment({ ANJOLAV_APP_ENV: 'development', ANJOLAV_PDV_ENABLED: 'true', ANJOLAV_PDV_FINANCIAL_READS_ENABLED: 'true' })).pdvFinancialReadsEnabled, true);
});

test('recebimento doméstico experimental tem opt-in próprio e apenas DEV', () => {
  assert.equal(loadConfig(environment()).pdvDomesticReceiptEnabled, false);
  assert.throws(() => loadConfig(environment({ ANJOLAV_PDV_DOMESTIC_RECEIPT_ENABLED: 'true' })), /Recebimento doméstico/);
  assert.throws(() => loadConfig(environment({ ANJOLAV_APP_ENV: 'test', ANJOLAV_PDV_ENABLED: 'true', ANJOLAV_PDV_DOMESTIC_RECEIPT_ENABLED: 'true' })), /development/);
  assert.throws(() => loadConfig(environment({ ANJOLAV_APP_ENV: 'production', ANJOLAV_PDV_ENABLED: 'true', ANJOLAV_PDV_DOMESTIC_RECEIPT_ENABLED: 'true' })));
  assert.equal(loadConfig(environment({ ANJOLAV_APP_ENV: 'development', ANJOLAV_PDV_ENABLED: 'true', ANJOLAV_PDV_DOMESTIC_RECEIPT_ENABLED: 'true' })).pdvDomesticReceiptEnabled, true);
});
