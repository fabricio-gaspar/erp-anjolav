\set ON_ERROR_STOP on
-- LABORATÓRIO ISOLADO APENAS. Não é migration automática. Requer ACL 01/02.
-- O marcador não prova isolamento; roles são globais a todo o cluster.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $guard$
DECLARE n int;
BEGIN
  IF current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$'
     OR current_setting('anjolav.acl_clone_guard',true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO' THEN
    RAISE EXCEPTION 'Clone ou marcador inválido';
  END IF;
  IF to_regrole('anjolav_activation_scope_owner') IS NOT NULL
     OR to_regprocedure('private.anjolav_activation_scope(uuid,uuid,uuid,text)') IS NOT NULL
     OR to_regclass('app_auth.admin_activation_tokens') IS NOT NULL
     OR to_regclass('app_auth.admin_activation_audit') IS NOT NULL THEN
    RAISE EXCEPTION 'Objetos existentes requerem revisão';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname='anjolav_api' AND NOT r.rolcanlogin
      AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolreplication)
     OR EXISTS (SELECT 1 FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls)
       AND pg_has_role('anjolav_api',r.oid,'MEMBER')) THEN
    RAISE EXCEPTION 'Papel API ausente ou inseguro';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname='anjolav_context_owner' AND
      (r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication))
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_context_owner')
     OR EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member
       WHERE r.rolname='anjolav_context_owner') THEN
    RAISE EXCEPTION 'Owner de contexto ausente ou inseguro';
  END IF;
  SELECT count(*) INTO n FROM (VALUES
    ('private.current_tenant_id()','b89b7ae3e805d8a0df19c4c75f60c2de'),
    ('private.is_tenant_admin(uuid)','355147c5fbf91d77052861b9e5475205'),
    ('private.is_tenant_admin_member(uuid)','5b959d6ce6e39324ae99f8678c459690'),
    ('private.admin_mfa_satisfied(uuid)','f8fd89367a9850a6951b349b1b176fec'),
    ('private.is_tenant_member(uuid)','e6b02d9842d265883fe3f83861f958fb'),
    ('private.is_platform_admin(uuid)','c342b17acbeee019a82eab52ee2113ac')
  ) e(sig,digest) JOIN pg_proc p ON p.oid=to_regprocedure(e.sig)
  WHERE p.prosecdef AND pg_get_userbyid(p.proowner)='anjolav_context_owner'
    AND md5(pg_get_functiondef(p.oid))=e.digest;
  IF n<>6 OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('auth.uid()')
      AND NOT p.prosecdef AND md5(pg_get_functiondef(p.oid))='ea3b41bf29e2ad573067939329aa088e')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('auth.jwt()')
      AND NOT p.prosecdef AND md5(pg_get_functiondef(p.oid))='20054548ba2003f61a6bcb472175700b')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('private.current_authenticator_assurance_level()')
      AND NOT p.prosecdef AND md5(pg_get_functiondef(p.oid))='ac079341245725b781cce356ddff0fe9') THEN
    RAISE EXCEPTION 'Contexto não corresponde ao laboratório revisado';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES ('public.tenant_memberships'),('public.funcionarios'),
       ('auth.users'),('auth.identities'),('auth.mfa_factors')) t(n)
     WHERE NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid=to_regclass(t.n) AND c.relkind='r' AND c.relrowsecurity)) THEN
    RAISE EXCEPTION 'RLS de vínculos ou funcionários indisponível';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace n CROSS JOIN pg_roles r
     WHERE n.nspname IN ('public','private','auth') AND NOT r.rolsuper AND r.rolcanlogin
       AND has_schema_privilege(r.oid,n.oid,'CREATE')) THEN
    RAISE EXCEPTION 'Schema de contexto permite CREATE por login';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace n
    CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
    LEFT JOIN pg_roles r ON r.oid=a.grantee WHERE n.nspname IN ('public','private','auth')
      AND a.privilege_type='CREATE' AND a.grantee<>n.nspowner
      AND (a.grantee=0 OR NOT coalesce(r.rolsuper,false))) THEN
    RAISE EXCEPTION 'Schema de contexto possui CREATE excessivo';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace n JOIN pg_roles owner ON owner.oid=n.nspowner
    WHERE n.nspname IN ('public','private','auth') AND NOT owner.rolsuper
      AND NOT (owner.rolname='pg_database_owner' AND EXISTS (
        SELECT 1 FROM pg_database d JOIN pg_roles dbowner ON dbowner.oid=d.datdba
        WHERE d.datname=current_database() AND dbowner.rolsuper))) THEN
    RAISE EXCEPTION 'Owner de schema não confiável';
  END IF;
END
$guard$;

CREATE ROLE anjolav_activation_scope_owner NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
GRANT USAGE ON SCHEMA auth,private,public TO anjolav_activation_scope_owner;
GRANT EXECUTE ON FUNCTION auth.uid(),private.current_tenant_id(),private.is_tenant_admin(uuid),
  private.is_tenant_admin_member(uuid) TO anjolav_activation_scope_owner;
GRANT SELECT (user_id,tenant_id,enabled,is_active) ON public.tenant_memberships TO anjolav_activation_scope_owner;
GRANT SELECT (user_id,tenant_id,ativo) ON public.funcionarios TO anjolav_activation_scope_owner;
-- Read only the targeted legacy row under RLS; the function returns a boolean,
-- never the password hash. A nonempty hash or external identity blocks issuance.
GRANT SELECT (id,encrypted_password,is_sso_user) ON auth.users TO anjolav_activation_scope_owner;
GRANT SELECT (user_id,provider) ON auth.identities TO anjolav_activation_scope_owner;
GRANT SELECT (user_id) ON auth.mfa_factors TO anjolav_activation_scope_owner;
CREATE POLICY anjolav_activation_membership_read ON public.tenant_memberships FOR SELECT TO anjolav_activation_scope_owner
  USING (auth.uid() IS NOT NULL AND user_id::text=current_setting('anjolav.activation_target',true));
CREATE POLICY anjolav_activation_employee_read ON public.funcionarios FOR SELECT TO anjolav_activation_scope_owner
  USING (auth.uid() IS NOT NULL AND user_id::text=current_setting('anjolav.activation_target',true));
CREATE POLICY anjolav_activation_legacy_user_read ON auth.users FOR SELECT TO anjolav_activation_scope_owner
  USING (auth.uid() IS NOT NULL AND id::text=current_setting('anjolav.activation_target',true));
CREATE POLICY anjolav_activation_legacy_identity_read ON auth.identities FOR SELECT TO anjolav_activation_scope_owner
  USING (auth.uid() IS NOT NULL AND user_id::text=current_setting('anjolav.activation_target',true));
CREATE POLICY anjolav_activation_legacy_mfa_read ON auth.mfa_factors FOR SELECT TO anjolav_activation_scope_owner
  USING (auth.uid() IS NOT NULL AND user_id::text=current_setting('anjolav.activation_target',true));

CREATE FUNCTION private.anjolav_activation_scope(_tenant uuid,_target uuid,_actor uuid,_mode text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER VOLATILE
SET search_path=pg_catalog,pg_temp
SET row_security=on
AS $body$
DECLARE membership_count bigint; eligible_membership bigint; employee_count bigint; eligible_employee bigint;
  legacy_users bigint; legacy_without_password bigint; external_identities bigint; legacy_mfa bigint;
BEGIN
  IF _tenant IS NULL OR _target IS NULL OR auth.uid() IS NULL THEN RETURN false; END IF;
  IF _mode='issue' THEN
    IF _actor IS NULL OR _actor<>auth.uid() OR _actor=_target OR
       private.current_tenant_id() IS DISTINCT FROM _tenant OR
       private.is_tenant_admin_member(_tenant) IS DISTINCT FROM true OR
       private.is_tenant_admin(_tenant) IS DISTINCT FROM true THEN RETURN false; END IF;
  ELSIF _mode='consume' THEN
    IF _actor IS NOT NULL OR auth.uid()<>_target THEN RETURN false; END IF;
  ELSE RETURN false; END IF;
  IF NOT row_security_active('public.tenant_memberships'::regclass) OR
     NOT row_security_active('public.funcionarios'::regclass) OR
     NOT row_security_active('auth.users'::regclass) OR NOT row_security_active('auth.identities'::regclass) OR
     NOT row_security_active('auth.mfa_factors'::regclass) THEN RAISE EXCEPTION 'RLS indisponível'; END IF;
  PERFORM set_config('anjolav.activation_target',_target::text,true);
  SELECT count(*),count(*) FILTER (WHERE tenant_id=_tenant AND enabled AND is_active)
    INTO membership_count,eligible_membership FROM public.tenant_memberships WHERE user_id=_target;
  SELECT count(*),count(*) FILTER (WHERE tenant_id=_tenant AND ativo)
    INTO employee_count,eligible_employee FROM public.funcionarios WHERE user_id=_target;
  SELECT count(*),count(*) FILTER (WHERE coalesce(encrypted_password,'')='' AND is_sso_user IS FALSE)
    INTO legacy_users,legacy_without_password FROM auth.users WHERE id=_target;
  SELECT count(*) INTO external_identities FROM auth.identities WHERE user_id=_target AND provider IS DISTINCT FROM 'email';
  SELECT count(*) INTO legacy_mfa FROM auth.mfa_factors WHERE user_id=_target;
  PERFORM set_config('anjolav.activation_target','',true);
  RETURN membership_count=1 AND eligible_membership=1 AND employee_count=1 AND eligible_employee=1
    AND legacy_users=1 AND legacy_without_password=1 AND external_identities=0 AND legacy_mfa=0;
END
$body$;
REVOKE ALL ON FUNCTION private.anjolav_activation_scope(uuid,uuid,uuid,text) FROM PUBLIC;
GRANT CREATE ON SCHEMA private TO anjolav_activation_scope_owner;
ALTER FUNCTION private.anjolav_activation_scope(uuid,uuid,uuid,text) OWNER TO anjolav_activation_scope_owner;
REVOKE CREATE ON SCHEMA private FROM anjolav_activation_scope_owner;
GRANT EXECUTE ON FUNCTION private.anjolav_activation_scope(uuid,uuid,uuid,text) TO anjolav_api;

CREATE TABLE app_auth.admin_activation_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES app_auth.accounts(id),
  tenant_id uuid NOT NULL,
  issuer_id uuid NOT NULL REFERENCES app_auth.accounts(id),
  target_session_version integer NOT NULL CHECK (target_session_version>=0),
  token_hash char(64) NOT NULL UNIQUE,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL CHECK (expires_at>issued_at),
  consumed_at timestamptz
);
CREATE INDEX admin_activation_tokens_account_active_idx ON app_auth.admin_activation_tokens(account_id) WHERE consumed_at IS NULL;
CREATE TABLE app_auth.admin_activation_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_id uuid NOT NULL REFERENCES app_auth.admin_activation_tokens(id),
  tenant_id uuid NOT NULL, issuer_id uuid NOT NULL, target_id uuid NOT NULL,
  event text NOT NULL CHECK (event IN ('issued','consumed')),
  occurred_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON app_auth.admin_activation_tokens,app_auth.admin_activation_audit FROM PUBLIC,authenticated,anjolav_api;
GRANT SELECT (id,account_id,tenant_id,issuer_id,target_session_version,token_hash,expires_at,consumed_at),
  INSERT (account_id,tenant_id,issuer_id,target_session_version,token_hash,expires_at), UPDATE (consumed_at)
  ON app_auth.admin_activation_tokens TO anjolav_api;
GRANT INSERT (token_id,tenant_id,issuer_id,target_id,event) ON app_auth.admin_activation_audit TO anjolav_api;

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member
       WHERE r.rolname='anjolav_activation_scope_owner')
     OR has_schema_privilege('anjolav_activation_scope_owner','private','CREATE')
     OR EXISTS (SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
        WHERE p.oid='private.anjolav_activation_scope(uuid,uuid,uuid,text)'::regprocedure
          AND a.grantee NOT IN (p.proowner,'anjolav_api'::regrole)) THEN
    RAISE EXCEPTION 'Privilégios do helper excedem o escopo';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname IN ('public','private','auth','storage','app_auth') AND c.relkind IN ('r','p','v','m','f')
      AND (has_table_privilege('anjolav_activation_scope_owner',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege('anjolav_activation_scope_owner',c.oid,'INSERT,UPDATE,REFERENCES')
        OR ((n.nspname,c.relname) NOT IN (('public','tenant_memberships'),('public','funcionarios'),
            ('auth','users'),('auth','identities'),('auth','mfa_factors'))
          AND (has_table_privilege('anjolav_activation_scope_owner',c.oid,'SELECT')
            OR has_any_column_privilege('anjolav_activation_scope_owner',c.oid,'SELECT'))))) THEN
    RAISE EXCEPTION 'Owner de escopo possui acesso excedente';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES ('public','tenant_memberships',ARRAY['user_id','tenant_id','enabled','is_active']),
    ('public','funcionarios',ARRAY['user_id','tenant_id','ativo']),('auth','users',ARRAY['id','encrypted_password','is_sso_user']),
    ('auth','identities',ARRAY['user_id','provider']),('auth','mfa_factors',ARRAY['user_id'])) x(schema_name,rel,allowed)
    JOIN pg_namespace n ON n.nspname=x.schema_name JOIN pg_class c ON c.relnamespace=n.oid AND c.relname=x.rel
    WHERE has_table_privilege('anjolav_activation_scope_owner',c.oid,'SELECT') OR EXISTS (
      SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
        AND NOT (a.attname=ANY(x.allowed)) AND has_column_privilege('anjolav_activation_scope_owner',c.oid,a.attnum,'SELECT'))) THEN
    RAISE EXCEPTION 'SELECT do owner de escopo excede as colunas necessárias';
  END IF;
  IF has_table_privilege('anjolav_api','app_auth.admin_activation_audit','SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR has_any_column_privilege('anjolav_api','app_auth.admin_activation_audit','SELECT,UPDATE,REFERENCES')
     OR has_table_privilege('anjolav_api','app_auth.admin_activation_tokens','UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='app_auth.admin_activation_tokens'::regclass
       AND a.attnum>0 AND NOT a.attisdropped AND a.attname<>'consumed_at'
       AND has_column_privilege('anjolav_api',a.attrelid,a.attnum,'UPDATE')) THEN
    RAISE EXCEPTION 'Privilégios de tokens/auditoria excedem o escopo';
  END IF;
END
$post$;
COMMIT;
