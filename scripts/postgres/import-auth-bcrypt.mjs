#!/usr/bin/env node
// No credential value is selected or returned to Node. The approved migration
// automatically selects only identities satisfying all technical invariants.
import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { LEGACY_BCRYPT_PATTERN } from "../../services/core-api/src/legacy-bcrypt-policy.mjs";

const pg = createRequire(new URL("../../services/core-api/package.json", import.meta.url))("pg");
const ROLE = /^[a-z_][a-z0-9_]{0,62}$/;
const DB = /^anjolav_(?:dev_[a-z0-9_]+|acl_clone_[a-z0-9_]+)$/;

// The source, account, employee and contact must all describe one identity.
// Suspect, previously changed, ambiguous, disabled or MFA-protected users
// are deliberately excluded; no format/identity exception authorizes access.
const eligible = `select a.id
  from app_auth.accounts a join auth.users u on u.id=a.id
  where a.password_hash is null and a.must_activate is true and a.account_status='active'
    and a.password_changed_at is null and a.session_version=0
    and a.email=btrim(a.email) and char_length(a.email)<=254
    and a.email ~* '^[^[:space:]@,()%]+@[^[:space:]@,()%]+[.][^[:space:]@,()%]+$'
    and lower(btrim(u.email))=lower(a.email)
    and (a.login_name is null or (a.login_name=btrim(a.login_name) and
      (lower(a.login_name) ~ '^[a-z0-9._-]{2,64}$' or
       a.login_name ~* '^[^[:space:]@,()%]+@[^[:space:]@,()%]+[.][^[:space:]@,()%]+$')))
    and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=now()) and u.is_sso_user is false
    and coalesce(u.encrypted_password ~ $1::text,false)
    and (select count(*) from auth.identities i where i.user_id=u.id and i.provider='email')=1
    and exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='email'
      and lower(btrim(i.identity_data->>'email'))=lower(a.email))
    and not exists(select 1 from auth.mfa_factors m where m.user_id=u.id)
    and (select count(*) from public.funcionarios f where f.user_id=a.id)=1
    and exists(select 1 from public.funcionarios f
      join public.tenant_memberships m on m.user_id=f.user_id and m.tenant_id=f.tenant_id
      join public.tenants t on t.id=m.tenant_id
      where f.user_id=a.id and f.ativo is true and lower(btrim(f.email))=lower(a.email)
        and nullif(lower(btrim(f.login)),'') is not distinct from nullif(lower(btrim(a.login_name)),'')
        and m.enabled and m.is_active and t.status='active')
    and not exists(select 1 from app_auth.accounts other where other.id<>a.id and (
      lower(btrim(other.email))=lower(btrim(a.email)) or
      lower(btrim(other.login_name))=lower(btrim(a.email)) or
      (nullif(btrim(a.login_name),'') is not null and
        (lower(btrim(other.email))=lower(btrim(a.login_name)) or
         lower(btrim(other.login_name))=lower(btrim(a.login_name))))))`;

async function main() {
  const args = process.argv.slice(2);
  assert.ok(args.length === 1 && ["--plan", "--apply"].includes(args[0]), "Uso: import-auth-bcrypt.mjs --plan|--apply");
  const env = process.env, apply = args[0] === "--apply";
  assert.equal(env.ANJOLAV_BCRYPT_IMPORT_GUARD, "DEV_ISOLADO_IDENTIDADES_CONFERIDAS");
  const socket = env.ANJOLAV_BCRYPT_IMPORT_SOCKET, database = env.ANJOLAV_BCRYPT_IMPORT_DATABASE;
  const user = env.ANJOLAV_BCRYPT_IMPORT_USER, port = env.ANJOLAV_BCRYPT_IMPORT_PORT;
  assert.ok(typeof socket === "string" && path.isAbsolute(socket) && await realpath(socket) === path.resolve(socket), "Socket Unix real obrigatório.");
  assert.ok(DB.test(database || "") && ROLE.test(user || "") && /^[0-9]{1,5}$/.test(port || "") && Number(port) >= 1 && Number(port) <= 65535, "Destino inválido.");
  const client = new pg.Client({ host: path.resolve(socket), port: Number(port), database, user,
    password: env.ANJOLAV_BCRYPT_IMPORT_PASSWORD ?? "", ssl: false, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    await client.query(apply ? "begin isolation level serializable" : "begin isolation level repeatable read read only");
    await client.query("set local search_path=pg_catalog");
    await client.query("set local row_security=off");
    await client.query("set local lock_timeout='3s'");
    await client.query("set local statement_timeout='30s'");
    const target = await client.query("select current_database() as db, inet_server_addr() is null as unix_socket");
    assert.ok(target.rows.length === 1 && target.rows[0].db === database && target.rows[0].unix_socket === true, "Destino não confirmado.");
    if (apply) await client.query(`lock table auth.users, auth.identities, auth.mfa_factors, public.funcionarios,
      public.tenant_memberships, public.tenants, app_auth.accounts, app_auth.refresh_tokens,
      app_auth.activation_tokens, app_auth.password_reset_tokens, app_auth.mfa_challenges in share row exclusive mode`);

    // Only aggregate facts return to Node; PostgreSQL copies the selected
    // hash directly to app_auth and the plan never exposes identity or hash.
    const awaiting = await client.query(`select count(*)::int as n from app_auth.accounts
      where password_hash is null and must_activate is true`);
    let count;
    if (!apply) {
      const result = await client.query(`select count(*)::int as n from (${eligible}) candidate`, [LEGACY_BCRYPT_PATTERN]);
      count = result.rows[0].n;
    } else {
      await client.query("create temporary table anjolav_bcrypt_candidates (id uuid primary key) on commit drop");
      await client.query(`insert into pg_temp.anjolav_bcrypt_candidates (id) ${eligible}`, [LEGACY_BCRYPT_PATTERN]);
      const candidates = await client.query("select count(*)::int as n from pg_temp.anjolav_bcrypt_candidates");
      count = candidates.rows[0].n;
      const updated = await client.query(`update app_auth.accounts a set password_hash=u.encrypted_password,
        must_activate=false, session_version=a.session_version+1 from auth.users u, pg_temp.anjolav_bcrypt_candidates c
        where a.id=c.id and u.id=a.id and a.password_hash is null and a.must_activate is true
          and u.encrypted_password ~ $1::text`, [LEGACY_BCRYPT_PATTERN]);
      assert.equal(updated.rowCount, count, "A seleção mudou; importação revertida.");
      await client.query(`update app_auth.refresh_tokens set revoked_at=now()
        where account_id in (select id from pg_temp.anjolav_bcrypt_candidates) and revoked_at is null`);
      for (const table of ["activation_tokens", "password_reset_tokens", "mfa_challenges"]) {
        await client.query(`update app_auth.${table} set consumed_at=now()
          where account_id in (select id from pg_temp.anjolav_bcrypt_candidates) and consumed_at is null`);
      }
    }
    await client.query(apply ? "commit" : "rollback");
    process.stdout.write(`${apply ? "Aplicado" : "Plano"}: ${count} elegível(is); ${awaiting.rows[0].n - count} pendente(s) mantida(s). Nenhum hash exibido.\n`);
  } catch (error) { await client.query("rollback").catch(() => {}); throw error; }
  finally { await client.end(); }
}

main().catch(error => {
  const reason = error.code === "ERR_ASSERTION" ? error.message : `falha de entrada ou banco (${/^[A-Z0-9_]{1,20}$/.test(error.code || "") ? error.code : "erro"})`;
  process.stderr.write(`Importação interrompida: ${reason}\n`); process.exitCode = 1;
});
