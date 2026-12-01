\set ON_ERROR_STOP on
-- RASCUNHO DE LABORATÓRIO: NÃO APLICADO E NÃO TESTADO.
-- Exclusivo para o clone isolado após as etapas 01, 02 e 03. Nunca aplicar em
-- MAIN/VPS. O runner de migrations não executa este arquivo automaticamente.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
DECLARE f record; n integer;
BEGIN
  IF current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$'
     OR current_setting('anjolav.acl_clone_guard', true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO' THEN
    RAISE EXCEPTION 'Banco ou marcador de clone incorreto';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anjolav_file_lock_owner')
     OR to_regprocedure('private.anjolav_lock_authorized_file(text,text,uuid)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('storage.objects')
       AND p.polname IN ('anjolav_file_lock_read','anjolav_file_lock_share','anjolav_file_lock_no_update')) THEN
    RAISE EXCEPTION 'Papel, função ou policies de bloqueio já existem';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('storage.objects')
      AND c.relkind = 'r' AND c.relrowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anjolav_api' AND NOT rolsuper
       AND NOT rolbypassrls AND NOT rolcanlogin AND NOT rolcreaterole AND NOT rolcreatedb)
     OR NOT has_schema_privilege('anjolav_api', 'private', 'USAGE')
     OR has_table_privilege('anjolav_api', 'storage.objects', 'UPDATE')
     OR has_any_column_privilege('anjolav_api', 'storage.objects', 'UPDATE') THEN
    RAISE EXCEPTION 'RLS, papel API ou privilégios de storage inseguros';
  END IF;
  FOR f IN SELECT * FROM (VALUES
    ('anjolav_file_scope_owner'), ('anjolav_context_owner'), ('anjolav_acl_quarantine')) AS r(name)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = f.name AND NOT rolsuper AND NOT rolbypassrls
        AND NOT rolcanlogin AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication)
       OR EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid OR r.oid = m.member
          WHERE r.rolname = f.name) THEN
      RAISE EXCEPTION 'Papel de etapa anterior ausente ou inseguro';
    END IF;
  END LOOP;
  -- Do not trust a restored security-definer function merely because it exists.
  SELECT count(*) INTO n FROM (VALUES
    ('private','order_attachment_access','_path text','36c184af46367d02858e97c6143782b2','anjolav_file_scope_owner'),
    ('private','can_access_delivery_evidence','_object_name text','6fcb61bf921a69f4307924d9833bca4e','anjolav_file_scope_owner'),
    ('private','current_tenant_id','','b89b7ae3e805d8a0df19c4c75f60c2de','anjolav_context_owner')
  ) e(schema_name,name,args,digest,owner_name)
  JOIN pg_namespace ns ON ns.nspname=e.schema_name
  JOIN pg_proc p ON p.pronamespace=ns.oid AND p.proname=e.name
    AND pg_get_function_identity_arguments(p.oid)=e.args AND p.prokind='f' AND p.prosecdef
  WHERE md5(pg_get_functiondef(p.oid))=e.digest AND pg_get_userbyid(p.proowner)=e.owner_name;
  IF n <> 3 OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('auth.uid()')
    AND NOT p.prosecdef AND md5(pg_get_functiondef(p.oid))='ea3b41bf29e2ad573067939329aa088e') THEN
    RAISE EXCEPTION 'Funções de autorização não correspondem à etapa de laboratório';
  END IF;
END
$preflight$;

CREATE ROLE anjolav_file_lock_owner NOLOGIN NOSUPERUSER NOBYPASSRLS
  NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
GRANT USAGE ON SCHEMA auth, private, storage TO anjolav_file_lock_owner;
GRANT EXECUTE ON FUNCTION auth.uid(), private.current_tenant_id(),
  private.order_attachment_access(text), private.can_access_delivery_evidence(text) TO anjolav_file_lock_owner;
-- FOR SHARE requires UPDATE on at least one column. The role has no login and
-- is not granted to the API; the restrictive policy below forbids real UPDATE.
GRANT SELECT (id, bucket_id, name, version, metadata), UPDATE (id) ON storage.objects TO anjolav_file_lock_owner;

CREATE POLICY anjolav_file_lock_read ON storage.objects FOR SELECT TO anjolav_file_lock_owner
USING (auth.uid() IS NOT NULL AND split_part(name, '/', 1) = private.current_tenant_id()::text
  AND CASE bucket_id WHEN 'order-attachments' THEN private.order_attachment_access(name)
    WHEN 'delivery-evidence' THEN private.can_access_delivery_evidence(name) ELSE false END);
CREATE POLICY anjolav_file_lock_share ON storage.objects FOR UPDATE TO anjolav_file_lock_owner
USING (auth.uid() IS NOT NULL AND split_part(name, '/', 1) = private.current_tenant_id()::text
  AND CASE bucket_id WHEN 'order-attachments' THEN private.order_attachment_access(name)
    WHEN 'delivery-evidence' THEN private.can_access_delivery_evidence(name) ELSE false END)
WITH CHECK (false);
-- Restrictive policy also prevents an unrelated permissive policy from allowing
-- an actual update for this role. It does not block SELECT FOR SHARE.
CREATE POLICY anjolav_file_lock_no_update ON storage.objects AS RESTRICTIVE
FOR UPDATE TO anjolav_file_lock_owner USING (true) WITH CHECK (false);

CREATE FUNCTION private.anjolav_lock_authorized_file(_bucket text, _path text, _actor uuid)
RETURNS TABLE(object_id text, tenant_id text, bucket_id text, name text, object_version text, size_bytes text)
LANGUAGE plpgsql SECURITY DEFINER VOLATILE
SET search_path = pg_catalog, pg_temp
SET row_security = on
AS $function$
BEGIN
  IF NOT pg_catalog.row_security_active('storage.objects'::regclass) THEN
    RAISE EXCEPTION 'storage.objects RLS unavailable';
  END IF;
  IF _actor IS NULL OR auth.uid() IS DISTINCT FROM _actor OR _bucket IS NULL OR _path IS NULL
     OR private.current_tenant_id() IS NULL
     OR split_part(_path, '/', 1) IS DISTINCT FROM private.current_tenant_id()::text THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT o.id::text, private.current_tenant_id()::text, o.bucket_id::text, o.name::text,
      o.version::text, o.metadata->>'size'
    FROM storage.objects AS o
    WHERE o.bucket_id = _bucket AND o.name = _path
      AND CASE _bucket WHEN 'order-attachments' THEN private.order_attachment_access(_path)
        WHEN 'delivery-evidence' THEN private.can_access_delivery_evidence(_path) ELSE false END
    FOR SHARE OF o;
END
$function$;
REVOKE ALL ON FUNCTION private.anjolav_lock_authorized_file(text,text,uuid) FROM PUBLIC;
GRANT CREATE ON SCHEMA private TO anjolav_file_lock_owner;
ALTER FUNCTION private.anjolav_lock_authorized_file(text,text,uuid) OWNER TO anjolav_file_lock_owner;
REVOKE CREATE ON SCHEMA private FROM anjolav_file_lock_owner;
GRANT EXECUTE ON FUNCTION private.anjolav_lock_authorized_file(text,text,uuid) TO anjolav_api;

DO $postflight$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member
       WHERE r.rolname='anjolav_file_lock_owner')
     OR has_schema_privilege('anjolav_file_lock_owner','private','CREATE')
     OR has_table_privilege('anjolav_api','storage.objects','UPDATE')
     OR has_any_column_privilege('anjolav_api','storage.objects','UPDATE')
     OR has_table_privilege('anjolav_file_lock_owner','storage.objects','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR has_any_column_privilege('anjolav_file_lock_owner','storage.objects','INSERT,REFERENCES')
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='storage.objects'::regclass
       AND a.attnum>0 AND NOT a.attisdropped AND a.attname <> 'id'
       AND has_column_privilege('anjolav_file_lock_owner',a.attrelid,a.attnum,'UPDATE'))
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='storage.objects'::regclass
       AND a.attnum>0 AND NOT a.attisdropped AND a.attname NOT IN ('id','bucket_id','name','version','metadata')
       AND has_column_privilege('anjolav_file_lock_owner',a.attrelid,a.attnum,'SELECT'))
     OR EXISTS (SELECT 1 FROM pg_proc p
       CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
       WHERE p.oid='private.anjolav_lock_authorized_file(text,text,uuid)'::regprocedure
       AND a.grantee NOT IN (p.proowner, 'anjolav_api'::regrole)) THEN
    RAISE EXCEPTION 'Privilégios ou ACL do bloqueio excedem o escopo';
  END IF;
END
$postflight$;
COMMIT;
