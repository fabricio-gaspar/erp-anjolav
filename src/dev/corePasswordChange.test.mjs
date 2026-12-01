import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { changeOwnPassword } from "./corePasswordChange.ts";

const account = "11111111-1111-4111-8111-111111111111";
const jwt = (sub = account, exp = Math.floor(Date.now() / 1000) + 600) => `x.${Buffer.from(JSON.stringify({ sub, exp })).toString("base64url")}.x`;
const context = { profile: {}, securityContext: {}, tenantContext: {} };
function fixture({ token = jwt(), failure = "" } = {}) {
  let cleared = 0;
  const calls = [];
  const client = {
    async changePassword(current, password) {
      calls.push(["change", current, password]);
      if (failure === "change") throw new Error("network error");
      return { accessToken: token, accessTokenExpiresIn: 600, refreshTokenExpiresAt: "2099-01-01T00:00:00Z" };
    },
    async context() { calls.push(["context"]); if (failure === "context") throw new Error("unavailable"); return context; },
    clearAccessToken() { cleared++; },
  };
  return { client, calls, cleared: () => cleared };
}

test("password rotation reloads context for the same account", async () => {
  const f = fixture();
  const result = await changeOwnPassword(f.client, account, "old", "new");
  assert.equal(result.accountId, account);
  assert.equal(result.context, context);
  assert.ok(result.expiresAt > Date.now());
  assert.deepEqual(f.calls, [["change", "old", "new"], ["context"]]);
  assert.equal(f.cleared(), 0);
});

test("password change fails closed on uncertain result, context failure, expired or foreign session", async () => {
  for (const options of [{ failure: "change" }, { failure: "context" }, { token: jwt(account, 1) }, { token: jwt("22222222-2222-4222-8222-222222222222") }, { token: "invalid" }]) {
    const f = fixture(options);
    await assert.rejects(changeOwnPassword(f.client, account, "old", "new"), /Entre novamente/);
    assert.equal(f.cleared(), 1);
    if (options.token) assert.equal(f.calls.length, 1);
  }
});
