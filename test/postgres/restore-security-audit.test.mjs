import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { auditRestoredSecurity } from "../../scripts/postgres/audit-restored-security.mjs";

const databaseUrl = process.env.CORE_API_TEST_DATABASE_URL;
const enabled = process.env.CORE_API_INTEGRATION_TEST === "1"
  && process.env.CORE_API_TEST_DISPOSABLE === "1" && Boolean(databaseUrl);

test("auditoria bloqueia função privilegiada pública e dona superusuária", { skip: !enabled }, async () => {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  let createdRole = false;
  let createdFunction = false;
  let createdPrivateSchema = false;
  let createdPrivateFunction = false;
  try {
    const database = await pool.query("select current_database() as name");
    assert.equal(database.rows[0].name, "anjolav_core_api_test");
    await pool.query("create role audit_fixture_owner nologin nosuperuser nobypassrls");
    createdRole = true;
    await pool.query("create function public.audit_fixture() returns integer language sql security definer as 'select 1'");
    createdFunction = true;
    await pool.query("create schema private");
    createdPrivateSchema = true;
    await pool.query("create function private.audit_fixture() returns integer language sql security definer as 'select 1'");
    createdPrivateFunction = true;
    const unsafe = await auditRestoredSecurity(pool);
    assert.equal(unsafe.definer_checks_pass, false);
    assert.ok(unsafe.public_executable >= 2);
    assert.ok(unsafe.superuser_owned >= 2);
    await pool.query("revoke execute on function public.audit_fixture() from public");
    await pool.query("revoke execute on function private.audit_fixture() from public");
    await pool.query("grant create on schema public to audit_fixture_owner");
    await pool.query("grant create on schema private to audit_fixture_owner");
    await pool.query("alter function public.audit_fixture() owner to audit_fixture_owner");
    await pool.query("alter function private.audit_fixture() owner to audit_fixture_owner");
    await pool.query("revoke create on schema public from audit_fixture_owner");
    await pool.query("revoke create on schema private from audit_fixture_owner");
    const fixed = await auditRestoredSecurity(pool);
    assert.equal(fixed.public_executable, 0);
    assert.equal(fixed.superuser_owned, 0);
    assert.equal(fixed.definer_checks_pass, true);
  } finally {
    if (createdFunction) await pool.query("drop function public.audit_fixture()").catch(() => undefined);
    if (createdPrivateFunction) await pool.query("drop function private.audit_fixture()").catch(() => undefined);
    if (createdRole) await pool.query("revoke create on schema public from audit_fixture_owner").catch(() => undefined);
    if (createdRole && createdPrivateSchema) await pool.query("revoke create on schema private from audit_fixture_owner").catch(() => undefined);
    if (createdPrivateSchema) await pool.query("drop schema private").catch(() => undefined);
    if (createdRole) await pool.query("drop role audit_fixture_owner").catch(() => undefined);
    await pool.end();
  }
});
