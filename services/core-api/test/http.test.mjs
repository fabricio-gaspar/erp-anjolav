import assert from "node:assert/strict";
import test from "node:test";
import { createApiServer } from "../src/http.mjs";

const config = {
  cookieSecure: true,
  corsOrigins: new Set(["https://erp.example.test"]),
  requestBodyLimitBytes: 4_096,
  requestTimeoutMs: 5_000,
  trustProxy: false,
};

async function withServer(callback) {
  const auth = {
    async login({ login }) {
      if (login === "mfa") {
        return {
          challengeToken: "challenge-token",
          mfaRequired: true,
          state: "mfa_required",
        };
      }
      return {
        accessToken: "access-token",
        accessTokenExpiresIn: 900,
        refreshToken: "refresh-token",
        refreshTokenExpiresAt: "2026-12-31T00:00:00.000Z",
        state: "authenticated",
      };
    },
  };
  const server = createApiServer({ auth, config, pool: { query: async () => ({ rows: [{ ok: 1 }] }) }, logger: { info() {}, error() {} } });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    return await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("health e CORS permitido respondem sem expor a API para outras origens", async () => {
  await withServer(async (baseUrl) => {
    const health = await fetch(`${baseUrl}/healthz`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: "ok" });

    const denied = await fetch(`${baseUrl}/healthz`, { headers: { Origin: "https://attacker.example" } });
    assert.equal(denied.status, 403);
  });
});

test("login guarda apenas refresh token em cookie HTTP-only", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", Origin: "https://erp.example.test" },
      body: JSON.stringify({ login: "operador", password: "Senha!MuitoForte2026" }),
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), "https://erp.example.test");
    assert.match(response.headers.get("set-cookie") || "", /HttpOnly/);
    assert.match(response.headers.get("set-cookie") || "", /Secure/);
    const payload = await response.json();
    assert.equal(payload.data.accessToken, "access-token");
    assert.equal("refreshToken" in payload.data, false);
  });
});

test("desafio MFA não mantém um refresh token anterior", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", Origin: "https://erp.example.test" },
      body: JSON.stringify({ login: "mfa", password: "Senha!MuitoForte2026" }),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("set-cookie") || "", /Max-Age=0/);
    const payload = await response.json();
    assert.equal(payload.data.state, "mfa_required");
    assert.equal("accessToken" in payload.data, false);
  });
});
