import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const provision = fs.readFileSync(path.join(root, "infrastructure/core-api/provision-api-role.sh"), "utf8");
const secrets = fs.readFileSync(path.join(root, "infrastructure/core-api/prepare-api-secrets.sh"), "utf8");

test("provisionamento dá à API somente o acesso herdado e conectado ao banco do ambiente", () => {
  assert.match(provision, /CREATE ROLE anjolav_api_login LOGIN INHERIT/);
  assert.match(provision, /ALTER ROLE anjolav_api_login INHERIT/);
  assert.match(provision, /GRANT anjolav_api TO anjolav_api_login/);
  assert.match(provision, /GRANT CONNECT ON DATABASE %I TO anjolav_api/);
  assert.doesNotMatch(provision, /NOSUPERUSER[\s\S]*SUPERUSER/);
});

test("segredos montados para o usuário node não ficam legíveis para todos", () => {
  assert.match(provision, /chown root:"\$runtime_gid" "\$database_url_file"/);
  assert.match(provision, /chmod 640 "\$database_url_file"/);
  assert.match(secrets, /chown root:"\$runtime_gid" "\$path"/);
  assert.match(secrets, /chmod 640 "\$path"/);
  assert.doesNotMatch(secrets, /chmod 644/);
});
