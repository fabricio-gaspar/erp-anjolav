import assert from "node:assert/strict";
import test from "node:test";
import { createCoreAuthClient, CoreAuthError } from "./coreAuthClient.ts";

const context = { profile: { id: "employee" }, securityContext: { tenantId: "tenant" }, tenantContext: {} };
const session = (accessToken = "access") => ({ accessToken, accessTokenExpiresIn: 900, refreshTokenExpiresAt: "2026-12-31T00:00:00.000Z" });
const authenticated = (token = "access") => ({ ...session(token), context, state: "authenticated" });
const json = (data, status = 200) => new globalThis.Response(JSON.stringify({ data }), { status });
const failure = (code, message, status) => new globalThis.Response(JSON.stringify({ error: { code, message } }), { status });

function fixture(handler) {
  const calls = [];
  const client = createCoreAuthClient({ baseUrl: "https://api.example.test/", fetch: async (url, init) => {
    calls.push({ url, ...init, parsedBody: init.body === undefined ? undefined : JSON.parse(init.body) });
    return handler(calls.at(-1), calls.length);
  } });
  return { client, calls };
}

test("login, context, refresh and logout use the exact HTTP contract", async () => {
  const { client, calls } = fixture(({ url }) => {
    if (url.endsWith("/login")) return json(authenticated());
    if (url.endsWith("/context")) return json(context);
    if (url.endsWith("/refresh")) return json(session("rotated"));
    return json({ ok: true });
  });
  assert.equal(client.getAccessToken(), null);
  assert.deepEqual(await client.login("operador", "senha"), authenticated());
  assert.deepEqual(await client.context(), context);
  assert.equal((await client.refresh()).accessToken, "rotated");
  assert.equal(client.getAccessToken(), "rotated");
  await client.logout();
  assert.equal(client.getAccessToken(), null);
  assert.deepEqual(calls.map((call) => [call.url, call.method, call.parsedBody, call.headers.Authorization]), [
    ["https://api.example.test/v1/auth/login", "POST", { login: "operador", password: "senha" }, undefined],
    ["https://api.example.test/v1/auth/context", "GET", undefined, "Bearer access"],
    ["https://api.example.test/v1/auth/refresh", "POST", {}, undefined],
    ["https://api.example.test/v1/auth/logout", "POST", {}, "Bearer rotated"],
  ]);
  for (const call of calls) {
    assert.equal(call.credentials, "include");
    assert.equal(call.cache, "no-store");
    assert.equal(call.redirect, "error");
    assert.equal(call.referrerPolicy, "no-referrer");
    if (call.method === "POST") assert.equal(call.headers["Content-Type"], "application/json");
  }
  await assert.rejects(client.context(), (error) => error.code === "authentication_required");
  assert.equal(calls.length, 4);
});

test("activation, password recovery and MFA follow server payloads", async () => {
  const challenge = { state: "mfa_enrollment_required", challengeToken: "challenge", mfaRequired: false, mfaEnrollmentRequired: true };
  const { client, calls } = fixture(({ url }) => {
    if (url.endsWith("/activate")) return json(challenge);
    if (url.endsWith("/enroll")) return json({ factorId: "factor", secret: "secret", uri: "otpauth://totp/example" });
    if (url.endsWith("/verify")) return json(authenticated());
    if (url.endsWith("/request")) return json({ accepted: true }, 202);
    if (url.endsWith("/change")) return json(session("changed"));
    if (url.endsWith("/reset")) return json(authenticated("reset"));
    return json({ ok: true });
  });
  assert.deepEqual(await client.activate("one-time", "senha"), challenge);
  assert.equal(client.getAccessToken(), null);
  assert.equal((await client.enrollMfa("challenge")).factorId, "factor");
  assert.equal((await client.verifyMfa("challenge", "factor", "123456")).state, "authenticated");
  assert.deepEqual(await client.requestPasswordReset("operador"), { accepted: true });
  await client.changePassword("old", "new");
  assert.equal(client.getAccessToken(), "changed");
  await client.resetPassword("reset-token", "new");
  await client.logoutAll();
  assert.deepEqual(calls.map(({ url, parsedBody, headers }) => [new globalThis.URL(url).pathname, parsedBody, headers.Authorization]), [
    ["/v1/auth/activate", { token: "one-time", password: "senha" }, undefined],
    ["/v1/auth/mfa/enroll", { challengeToken: "challenge" }, undefined],
    ["/v1/auth/mfa/verify", { challengeToken: "challenge", factorId: "factor", code: "123456" }, undefined],
    ["/v1/auth/password/reset/request", { login: "operador" }, undefined],
    ["/v1/auth/password/change", { currentPassword: "old", password: "new" }, "Bearer access"],
    ["/v1/auth/password/reset", { token: "reset-token", password: "new" }, undefined],
    ["/v1/auth/logout-all", {}, "Bearer reset"],
  ]);
});

test("authenticated MFA enrollment sends bearer and returns challenge", async () => {
  const { client, calls } = fixture(({ url }) => url.endsWith("/login") ? json(authenticated()) : json({ factorId: "factor", secret: "secret", uri: "uri", challengeToken: "new-challenge" }));
  await client.login("a", "b");
  assert.equal((await client.enrollMfa()).challengeToken, "new-challenge");
  assert.equal(calls[1].headers.Authorization, "Bearer access");
  assert.deepEqual(calls[1].parsedBody, {});
});

test("existing MFA factor is available for verification", async () => {
  const challenge = { state: "mfa_required", challengeToken: "challenge", factorId: "factor", mfaRequired: true, mfaEnrollmentRequired: false };
  const { client } = fixture(() => json(challenge));
  assert.deepEqual(await client.login("operador", "senha"), challenge);
  const incomplete = fixture(() => json({ ...challenge, factorId: undefined }));
  await assert.rejects(incomplete.client.login("operador", "senha"), (error) => error.code === "invalid_response");
});

test("errors preserve API status/code, do not leak thrown network errors, and discard uncertain sessions", async () => {
  const { client } = fixture(({ url }, n) => {
    if (url.endsWith("/login") && n === 1) return json(authenticated());
    if (url.endsWith("/context")) return failure("invalid_session", "Sua sessão expirou.", 401);
    if (url.endsWith("/refresh")) throw new Error("private request details");
    return new globalThis.Response("not json", { status: 503 });
  });
  await client.login("a", "b");
  await assert.rejects(client.context(), (error) => error instanceof CoreAuthError && error.status === 401 && error.code === "invalid_session");
  await assert.rejects(client.refresh(), (error) => error.code === "network_error" && !error.message.includes("private"));
  assert.equal(client.getAccessToken(), null);
  await assert.rejects(client.login("a", "b"), (error) => error.status === 503 && error.code === "http_error");
});

test("malformed success data fails closed and a failed logout clears local token", async () => {
  const { client } = fixture(({ url }, n) => {
    if (url.endsWith("/login")) return json(n === 1 ? { ...authenticated(), accessTokenExpiresIn: -1 } : authenticated());
    return failure("service_unavailable", "Indisponível", 503);
  });
  await assert.rejects(client.login("a", "b"), (error) => error.code === "invalid_response");
  assert.equal(client.getAccessToken(), null);
  await client.login("a", "b");
  await assert.rejects(client.logout(), (error) => error.status === 503);
  assert.equal(client.getAccessToken(), null);
});

test("concurrent refreshes share one request and a later retry is explicit", async () => {
  let active = 0;
  let maximum = 0;
  const { client } = fixture(async (_, n) => {
    active++;
    maximum = Math.max(maximum, active);
    await new Promise((resolve) => globalThis.setTimeout(resolve, 5));
    active--;
    return n === 1 ? failure("invalid_session", "Expirou", 401) : json(session(`token-${n}`));
  });
  const results = await Promise.allSettled([client.refresh(), client.refresh(), client.refresh()]);
  assert.equal(maximum, 1);
  assert.deepEqual(results.map((result) => result.status), ["rejected", "rejected", "rejected"]);
  assert.equal(client.getAccessToken(), null);
  assert.equal((await client.refresh()).accessToken, "token-2");
});

test("origins are restricted to HTTPS or explicit loopback HTTP", () => {
  for (const baseUrl of ["http://example.test", "https://user:pass@example.test", "https://example.test/path", "https://example.test/?x=1", "https://example.test/#x", "//example.test"]) {
    assert.throws(() => createCoreAuthClient({ baseUrl }));
  }
  for (const baseUrl of ["https://example.test", "http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"]) {
    assert.doesNotThrow(() => createCoreAuthClient({ baseUrl }));
  }
});
