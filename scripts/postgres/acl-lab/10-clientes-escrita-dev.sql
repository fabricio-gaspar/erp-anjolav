\set ON_ERROR_STOP on
-- PostgreSQL DEV isolado, após quarentena e contexto de autenticação (etapas 01–02).
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '3s';

DO $guard$
BEGIN
  IF current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$'
     OR inet_server_addr() IS NOT NULL
     OR current_setting('anjolav.acl_clone_guard', true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO' THEN
    RAISE EXCEPTION 'Aplique em clone DEV isolado pelo socket local';
  END IF;
END
$guard$;

LOCK TABLE public.clientes, public.enderecos_clientes, private.pdv_cliente_termos IN SHARE ROW EXCLUSIVE MODE;

DO $baseline$
DECLARE
  mismatched text;
  expected_address_policy constant text :=
    '((tenant_id = ( SELECT private.current_tenant_id() AS current_tenant_id)) AND ( SELECT private.has_any_module_access(''{clientes,ordens,agenda,faturamento,caixa,dashboard,relatorios}''::text[]) AS has_any_module_access) AND private.can_access_client(cliente_id))';
BEGIN
  IF NOT pg_has_role('anjolav_api', 'authenticated', 'USAGE')
     OR has_function_privilege('anjolav_api', 'private.can_access_client(uuid)', 'EXECUTE')
     OR EXISTS (
       SELECT FROM pg_roles r
       WHERE pg_has_role('anjolav_api', r.oid, 'MEMBER')
         AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
     )
     OR EXISTS (
       SELECT FROM pg_roles r
       WHERE r.rolname IN ('anjolav_acl_quarantine','anjolav_context_owner')
         AND (r.rolsuper OR r.rolbypassrls OR r.rolcanlogin OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication
           OR EXISTS (SELECT FROM pg_auth_members m WHERE r.oid IN (m.roleid,m.member)))
     )
     OR EXISTS (
       SELECT FROM (VALUES
         ('private.current_tenant_id()', 'b89b7ae3e805d8a0df19c4c75f60c2de', true),
         ('private.has_any_module_access(text[])', '1e7e54e6e31d05ea1bb45e9c07049cfd', true),
         ('private.can_access_area(text)', '51c2b66924596bef78f881cd6e087172', true),
         ('auth.uid()', 'ea3b41bf29e2ad573067939329aa088e', false)
       ) e(signature,digest,definer)
       LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.signature)
       WHERE p.prosecdef IS DISTINCT FROM e.definer OR md5(pg_get_functiondef(p.oid)) IS DISTINCT FROM e.digest
         OR (e.definer AND p.proowner <> 'anjolav_context_owner'::regrole)
     )
     OR EXISTS (
       SELECT FROM pg_namespace n WHERE n.nspname IN ('public','private','auth')
         AND has_schema_privilege('anjolav_api', n.oid, 'CREATE')
     ) THEN
    RAISE EXCEPTION 'ACL de contexto divergente';
  END IF;

  -- Compare event, timing, watched columns, WHEN, body and owner to the reviewed
  -- schema. Ignore DELETE-only triggers, since this role cannot delete.
  WITH expected(rel, name, trigger_md5, body_md5, definer, owner) AS (VALUES
    ('public.clientes', 'clientes_normalize_classification', '1367b45fc158bdfed0e7f6e404d58a69', '263c6a67751f9b4eebdb6048d5dd2370', false, 'postgres'),
    ('public.clientes', 'clientes_prevent_identity_duplicate', '347b1b6bdfd96cc59f6d95d0072d84a6', '759600df6490e551f4b9f53446a188c3', true, 'anjolav_acl_quarantine'),
    ('public.clientes', 'enforce_row_tenant', '671c127a21eee8ec3120ac77f4deec5b', 'fccb2d7a920122cc68cd17edea99fa08', true, 'anjolav_acl_quarantine'),
    ('public.clientes', 'guard_customer_price_mode', 'fb98459ffbf195d2d9e71e6d42f60444', '3ba842ec2ca59389971f909cf40d3198', true, 'anjolav_acl_quarantine'),
    ('public.clientes', 'pdv_indexar_termos_cliente', 'aabe330dcf1753bd07e1b6b0185ea987', '0e482985a384471d16ef50ce63861653', true, 'anjolav_acl_quarantine'),
    ('public.clientes', 'trg_updated_at_clientes', '21f7d131385d6f2f2df0a4c54cc8a1e2', 'd91f57c38409812b20360254042b0360', false, 'postgres'),
    ('public.clientes', 'update_clientes_updated_at', '4313b3a36280d18279aa9a72ba795d35', 'd91f57c38409812b20360254042b0360', false, 'postgres'),
    ('public.enderecos_clientes', 'enforce_row_tenant', '314aa9480dab8081d9907106e8b2614a', 'fccb2d7a920122cc68cd17edea99fa08', true, 'anjolav_acl_quarantine'),
    ('public.enderecos_clientes', 'normalize_client_address', 'bdb55965b8fa66a215e54339d407a84c', 'a1f46671e2829e98183a57808e19ce80', false, 'postgres'),
    ('public.enderecos_clientes', 'repair_client_primary_address', '23656cf738011242d1bb824819387caf', '75161f04e190774d14ebc652ebfda34b', false, 'postgres'),
    ('public.enderecos_clientes', 'trg_updated_at_enderecos_clientes', 'e34fe14c899853e31700e819fcdbefa8', 'd91f57c38409812b20360254042b0360', false, 'postgres'),
    ('public.enderecos_clientes', 'update_enderecos_clientes_updated_at', 'fdf6eead3edda725f545a330a4659b0a', 'd91f57c38409812b20360254042b0360', false, 'postgres')
  ), actual AS (
    SELECT t.tgrelid::regclass::text AS rel, t.tgname::text AS name,
           md5(pg_get_triggerdef(t.oid)) AS trigger_md5, md5(pg_get_functiondef(p.oid)) AS body_md5,
           p.prosecdef AS definer, pg_get_userbyid(p.proowner)::text AS owner, t.tgenabled
    FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE NOT t.tgisinternal
      AND ((t.tgrelid IN ('public.clientes'::regclass, 'public.enderecos_clientes'::regclass) AND t.tgtype & 20 <> 0)
        OR t.tgrelid='private.pdv_cliente_termos'::regclass)
  )
  SELECT string_agg(rel || '.' || name, ', ') INTO mismatched
  FROM expected e FULL JOIN actual a USING (rel, name)
  WHERE a.tgenabled IS DISTINCT FROM 'O'
    OR ROW(e.trigger_md5,e.body_md5,e.definer,e.owner) IS DISTINCT FROM ROW(a.trigger_md5,a.body_md5,a.definer,a.owner);
  IF mismatched IS NOT NULL THEN
    RAISE EXCEPTION 'Gatilhos de cadastro divergentes: %', mismatched;
  END IF;

  IF EXISTS (
    SELECT FROM (VALUES
      ('private.client_name_key(text)', 'b0a8ecd4a5e1d9cf8c132f9012c80ad8'),
      ('private.client_phone_key(text)', '7e4e30c40c60408ac7b1a10be1f6412b'),
      ('private.pdv_chaves_cliente(text,text,text,text,text,text)', 'f5b445ff5696a259b27179c1968dd7e1'),
      ('private.pdv_normalizar_termo(text)', '867973da3897bd531fdfb4553055a0ac')
    ) e(signature, digest)
    LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.signature)
    WHERE p.prosecdef IS DISTINCT FROM false OR md5(pg_get_functiondef(p.oid)) IS DISTINCT FROM e.digest
  ) THEN
    RAISE EXCEPTION 'Funções auxiliares de duplicidade ou busca divergentes';
  END IF;

  IF EXISTS (
    SELECT FROM (VALUES
      ('private.prevent_client_identity_duplicate()'::regprocedure),
      ('private.pdv_indexar_cliente()'::regprocedure),
      ('private.guard_customer_price_mode()'::regprocedure)
    ) f(oid)
    JOIN pg_proc p ON p.oid=f.oid
    WHERE (SELECT count(*) FROM pg_trigger t WHERE t.tgfoid=f.oid AND NOT t.tgisinternal) <> 1
       OR EXISTS (SELECT FROM aclexplode(coalesce(p.proacl, acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner)
  ) THEN
    RAISE EXCEPTION 'Função privilegiada compartilhada ou com ACL divergente';
  END IF;

  -- The referenced columns and partial predicates must be the real constraints,
  -- including the tenant on both sides of the address relationship.
  IF NOT EXISTS (
    SELECT FROM pg_constraint c WHERE c.conrelid='public.enderecos_clientes'::regclass
      AND c.contype='f' AND c.convalidated AND c.confrelid='public.clientes'::regclass
      AND pg_get_constraintdef(c.oid)='FOREIGN KEY (cliente_id, tenant_id) REFERENCES public.clientes(id, tenant_id)'
      AND (SELECT count(*) FROM pg_trigger t WHERE t.tgconstraint=c.oid
           AND t.tgrelid=c.conrelid AND t.tgisinternal AND t.tgenabled IN ('O','A'))=2
  ) OR EXISTS (
    SELECT FROM (VALUES
      ('public.clientes'::regclass, 'public.uq_clientes_tenant_documento',
       $index$CREATE UNIQUE INDEX uq_clientes_tenant_documento ON public.clientes USING btree (tenant_id, regexp_replace(cpf_cnpj, '\D'::text, ''::text, 'g'::text)) WHERE ((cpf_cnpj IS NOT NULL) AND (regexp_replace(cpf_cnpj, '\D'::text, ''::text, 'g'::text) <> ''::text))$index$),
      ('public.enderecos_clientes'::regclass, 'public.enderecos_clientes_one_active_primary',
       'CREATE UNIQUE INDEX enderecos_clientes_one_active_primary ON public.enderecos_clientes USING btree (tenant_id, cliente_id) WHERE (ativo AND principal)')
    ) e(rel, name, definition)
    LEFT JOIN pg_index i ON i.indexrelid=to_regclass(e.name) AND i.indrelid=e.rel
    WHERE i.indisvalid IS DISTINCT FROM true OR pg_get_indexdef(i.indexrelid) IS DISTINCT FROM e.definition
  ) THEN
    RAISE EXCEPTION 'FK composta ou índices únicos de cadastro divergentes';
  END IF;

  -- The existing permissions are inherited from authenticated. Pin the
  -- policies before adding new roles so no unexpected policy opens a path.
  WITH expected(rel,name,cmd,qual,check_expr) AS (
    SELECT r.rel, p.name, p.cmd,
      CASE WHEN p.qual THEN r.digest END,
      CASE WHEN p.check_expr THEN r.digest END
    FROM (VALUES ('public.clientes','08202d9a435d235d3a55b153657ead49'),
                 ('public.enderecos_clientes',md5(expected_address_policy))) r(rel,digest)
    CROSS JOIN (VALUES ('tenant_select','r',true,false), ('tenant_insert','a',false,true),
                       ('tenant_update','w',true,true), ('tenant_delete','d',true,false)) p(name,cmd,qual,check_expr)
    UNION ALL SELECT 'private.pdv_cliente_termos','pdv_ler_termo_do_cliente','r','b5a7c467681c39911de67fa02176fe6a',NULL
  ), actual AS (
    SELECT polrelid::regclass::text AS rel, polname::text AS name, polcmd::text AS cmd,
      polpermissive, polroles, md5(pg_get_expr(polqual,polrelid)) AS qual, md5(pg_get_expr(polwithcheck,polrelid)) AS check_expr
    FROM pg_policy WHERE polrelid IN ('public.clientes'::regclass,'public.enderecos_clientes'::regclass,'private.pdv_cliente_termos'::regclass)
  )
  SELECT string_agg(rel || '.' || name, ', ') INTO mismatched
  FROM expected e FULL JOIN actual a USING (rel,name)
  WHERE a.polpermissive IS DISTINCT FROM true OR a.polroles IS DISTINCT FROM ARRAY['authenticated'::regrole::oid]
     OR ROW(a.cmd,a.qual,a.check_expr) IS DISTINCT FROM ROW(e.cmd,e.qual,e.check_expr);
  IF mismatched IS NOT NULL THEN
    RAISE EXCEPTION 'Policies de cadastro divergentes: %', mismatched;
  END IF;

  -- The context owner's RLS is part of authorization. Do not record an
  -- already-weakened policy or disabled RLS as a trusted fingerprint.
  WITH expected(rel, name, digest) AS (VALUES
    ('public.tenant_memberships','anjolav_ctx_memberships','6a6b7c2a3a520c44377894171204e8d2'),
    ('public.tenants','anjolav_ctx_tenants','8518d1cc4aaf146bbd07d5659ad75ead'),
    ('public.platform_administrators','anjolav_ctx_platform','6a6b7c2a3a520c44377894171204e8d2'),
    ('public.tenant_security_settings','anjolav_ctx_security','491e63dd6c70e5678ce5bf05b1926e53'),
    ('public.area_permissoes','anjolav_ctx_areas','6a6b7c2a3a520c44377894171204e8d2'),
    ('public.funcionarios','anjolav_ctx_employees','6a6b7c2a3a520c44377894171204e8d2'),
    ('public.modulo_permissoes','anjolav_ctx_modules','e84c03a66664f34970460ebbdfc44d7e')
  ), actual AS (
    SELECT p.polrelid::regclass::text AS rel, p.polname::text AS name, p.polcmd,
      p.polpermissive, p.polroles, p.polwithcheck, md5(pg_get_expr(p.polqual,p.polrelid)) AS digest
    FROM pg_policy p WHERE p.polrelid IN (SELECT to_regclass(rel) FROM expected)
      AND (0=ANY(p.polroles) OR 'anjolav_context_owner'::regrole::oid=ANY(p.polroles))
  )
  SELECT string_agg(coalesce(e.rel,a.rel) || '.' || coalesce(e.name,a.name), ', ') INTO mismatched
  FROM expected e FULL JOIN actual a USING (rel,name)
  WHERE a.polcmd IS DISTINCT FROM 'r' OR a.polpermissive IS DISTINCT FROM true
    OR a.polroles IS DISTINCT FROM ARRAY['anjolav_context_owner'::regrole::oid]
    OR a.polwithcheck IS NOT NULL OR a.digest IS DISTINCT FROM e.digest;
  IF mismatched IS NOT NULL OR EXISTS (
    SELECT FROM (VALUES ('public.tenant_memberships'),('public.tenants'),('public.platform_administrators'),
      ('public.tenant_security_settings'),('public.area_permissoes'),('public.funcionarios'),('public.modulo_permissoes')) e(rel)
    LEFT JOIN pg_class c ON c.oid=to_regclass(e.rel)
    WHERE c.oid IS NULL OR NOT c.relrowsecurity OR pg_has_role('anjolav_context_owner',c.relowner,'MEMBER')
  ) THEN
    RAISE EXCEPTION 'RLS de contexto divergente: %', mismatched;
  END IF;
  IF EXISTS (
    SELECT FROM (VALUES
      ('public.tenant_memberships',ARRAY['tenant_id','user_id','enabled','is_active','role']),
      ('public.tenants',ARRAY['id','status','nome','slug']),
      ('public.platform_administrators',ARRAY['user_id','active']),
      ('public.tenant_security_settings',ARRAY['tenant_id','require_mfa_for_admins','updated_at']),
      ('public.area_permissoes',ARRAY['user_id','tenant_id','area']),
      ('public.funcionarios',ARRAY['id','user_id','tenant_id','ativo']),
      ('public.modulo_permissoes',ARRAY['funcionario_id','tenant_id','tem_acesso','modulo_key'])
    ) e(rel, allowed) JOIN pg_attribute a ON a.attrelid=to_regclass(e.rel) AND a.attnum>0 AND NOT a.attisdropped
    WHERE has_column_privilege('anjolav_context_owner',a.attrelid,a.attnum,'SELECT') IS DISTINCT FROM (a.attname::text=ANY(e.allowed))
       OR has_column_privilege('anjolav_context_owner',a.attrelid,a.attnum,'INSERT,UPDATE,REFERENCES')
       OR has_table_privilege('anjolav_context_owner',a.attrelid,'DELETE,TRUNCATE,TRIGGER')
  ) OR EXISTS (
    SELECT FROM pg_namespace n
    CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
    LEFT JOIN pg_roles r ON r.oid=a.grantee
    WHERE n.nspname IN ('public','private','auth') AND a.privilege_type='CREATE'
      AND a.grantee<>n.nspowner AND (a.grantee=0 OR NOT coalesce(r.rolsuper,false))
  ) THEN
    RAISE EXCEPTION 'ACL de contexto divergente';
  END IF;

  IF EXISTS (
    SELECT FROM pg_class c
    WHERE c.oid IN ('public.clientes'::regclass, 'public.enderecos_clientes'::regclass, 'private.pdv_cliente_termos'::regclass)
      AND (NOT c.relrowsecurity OR pg_has_role('anjolav_api', c.relowner, 'MEMBER'))
  ) THEN
    RAISE EXCEPTION 'RLS ausente ou ownership da API';
  END IF;
END
$baseline$;

CREATE ROLE anjolav_customer_duplicate_owner NOLOGIN NOINHERIT;
CREATE ROLE anjolav_customer_index_owner NOLOGIN NOINHERIT;
CREATE ROLE anjolav_customer_price_owner NOLOGIN NOINHERIT;
GRANT USAGE ON SCHEMA auth, public, private TO
  anjolav_customer_duplicate_owner, anjolav_customer_index_owner, anjolav_customer_price_owner;
GRANT EXECUTE ON FUNCTION auth.uid(), private.has_any_module_access(text[]) TO
  anjolav_customer_duplicate_owner, anjolav_customer_index_owner, anjolav_customer_price_owner;
GRANT EXECUTE ON FUNCTION private.current_tenant_id() TO anjolav_customer_duplicate_owner, anjolav_customer_index_owner;
GRANT EXECUTE ON FUNCTION private.can_access_area(text) TO anjolav_customer_index_owner;
GRANT EXECUTE ON FUNCTION private.client_name_key(text), private.client_phone_key(text) TO anjolav_customer_duplicate_owner;
GRANT EXECUTE ON FUNCTION private.pdv_chaves_cliente(text,text,text,text,text,text),
  private.pdv_normalizar_termo(text) TO anjolav_customer_index_owner;

-- The duplicate trigger must see all areas of the active tenant. The API
-- cannot assume this role or read the conflicting row through the trigger.
GRANT SELECT (tenant_id,id,ativo,razao_social,telefone,telefone2) ON public.clientes TO anjolav_customer_duplicate_owner;
CREATE POLICY customer_duplicate_dev ON public.clientes FOR SELECT TO anjolav_customer_duplicate_owner
  USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
         AND (SELECT private.has_any_module_access(ARRAY['clientes'])));

-- The actual PDV trigger deletes previous keys and regenerates them on update.
GRANT SELECT (cliente_id,tenant_id,area), DELETE ON private.pdv_cliente_termos TO anjolav_customer_index_owner;
GRANT INSERT (cliente_id,tenant_id,area,chave) ON private.pdv_cliente_termos TO anjolav_customer_index_owner;
CREATE POLICY customer_index_dev ON private.pdv_cliente_termos FOR ALL TO anjolav_customer_index_owner
  USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
         AND (SELECT private.has_any_module_access(ARRAY['clientes'])) AND private.can_access_area(area))
  WITH CHECK (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
              AND (SELECT private.has_any_module_access(ARRAY['clientes'])) AND private.can_access_area(area));

GRANT CREATE ON SCHEMA private TO anjolav_customer_duplicate_owner, anjolav_customer_index_owner, anjolav_customer_price_owner;
ALTER FUNCTION private.prevent_client_identity_duplicate() OWNER TO anjolav_customer_duplicate_owner;
ALTER FUNCTION private.pdv_indexar_cliente() OWNER TO anjolav_customer_index_owner;
ALTER FUNCTION private.guard_customer_price_mode() OWNER TO anjolav_customer_price_owner;
REVOKE CREATE ON SCHEMA private FROM anjolav_customer_duplicate_owner, anjolav_customer_index_owner, anjolav_customer_price_owner;

-- The original tenant function is shared with other ERP modules. Keep its
-- original path for other roles. API supplies the tenant explicitly, cannot
-- write unidade_id, and address linkage is checked by the composite FK.
CREATE FUNCTION private.customer_assert_tenant_dev() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $fn$
BEGIN
  IF auth.uid() IS NULL OR NEW.tenant_id IS NULL OR NEW.tenant_id IS DISTINCT FROM private.current_tenant_id() THEN
    RAISE EXCEPTION 'Operação fora da empresa ativa' USING ERRCODE='42501';
  END IF;
  IF TG_OP='UPDATE' THEN
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Vínculo do registro é imutável' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION private.customer_assert_tenant_dev() FROM PUBLIC, anon, authenticated, anjolav_api;

CREATE OR REPLACE TRIGGER enforce_row_tenant BEFORE INSERT OR UPDATE ON public.clientes
  FOR EACH ROW WHEN (current_user <> 'anjolav_api') EXECUTE FUNCTION private.assign_and_validate_row_tenant();
CREATE TRIGGER enforce_row_tenant_dev BEFORE INSERT OR UPDATE ON public.clientes
  FOR EACH ROW WHEN (current_user = 'anjolav_api') EXECUTE FUNCTION private.customer_assert_tenant_dev();

CREATE OR REPLACE TRIGGER enforce_row_tenant BEFORE INSERT OR UPDATE ON public.enderecos_clientes
  FOR EACH ROW WHEN (current_user <> 'anjolav_api') EXECUTE FUNCTION private.assign_and_validate_row_tenant();
CREATE TRIGGER enforce_row_tenant_dev BEFORE INSERT OR UPDATE ON public.enderecos_clientes
  FOR EACH ROW WHEN (current_user = 'anjolav_api') EXECUTE FUNCTION private.customer_assert_tenant_dev();

-- Put the legacy branch behind a PL/pgSQL invoker. PostgreSQL checks function
-- permissions when preparing an expression; a bare CASE inside the policy
-- still tries to execute the quarantined helper as the API.
CREATE FUNCTION private.customer_address_scope_dev(tenant uuid, customer uuid, operation text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $fn$
BEGIN
  IF current_user='anjolav_api' THEN
    RETURN operation IN ('r','a','w') AND (SELECT auth.uid()) IS NOT NULL
      AND tenant=(SELECT private.current_tenant_id())
      AND (SELECT private.has_any_module_access(ARRAY['clientes']))
      AND EXISTS (SELECT FROM public.clientes c WHERE c.id=customer AND c.tenant_id=tenant
        AND private.can_access_area(c.classificacao) AND (operation='r' OR c.ativo));
  END IF;

  RETURN tenant=(SELECT private.current_tenant_id())
    AND (SELECT private.has_any_module_access(ARRAY['clientes','ordens','agenda','faturamento','caixa','dashboard','relatorios']))
    AND private.can_access_client(customer);
END
$fn$;
REVOKE ALL ON FUNCTION private.customer_address_scope_dev(uuid,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.customer_address_scope_dev(uuid,uuid,text) TO authenticated;

ALTER POLICY tenant_select ON public.enderecos_clientes USING (private.customer_address_scope_dev(tenant_id,cliente_id,'r'));
ALTER POLICY tenant_insert ON public.enderecos_clientes WITH CHECK (private.customer_address_scope_dev(tenant_id,cliente_id,'a'));
ALTER POLICY tenant_update ON public.enderecos_clientes USING (private.customer_address_scope_dev(tenant_id,cliente_id,'w'))
  WITH CHECK (private.customer_address_scope_dev(tenant_id,cliente_id,'w'));
ALTER POLICY tenant_delete ON public.enderecos_clientes USING (private.customer_address_scope_dev(tenant_id,cliente_id,'d'));

-- Existing SELECT also serves PDV. The narrower module applies to writes only.
CREATE POLICY customer_tenant_read_dev ON public.clientes AS RESTRICTIVE FOR SELECT TO anjolav_api
  USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
         AND private.can_access_area(classificacao));
CREATE POLICY customer_insert_dev ON public.clientes AS RESTRICTIVE FOR INSERT TO anjolav_api
  WITH CHECK (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL AND ativo
         AND (SELECT private.has_any_module_access(ARRAY['clientes'])) AND private.can_access_area(classificacao));
CREATE POLICY customer_update_dev ON public.clientes AS RESTRICTIVE FOR UPDATE TO anjolav_api
  USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL AND ativo
         AND (SELECT private.has_any_module_access(ARRAY['clientes'])) AND private.can_access_area(classificacao))
  WITH CHECK (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL AND ativo
         AND (SELECT private.has_any_module_access(ARRAY['clientes'])) AND private.can_access_area(classificacao));

GRANT SELECT (id,tenant_id,tipo_pessoa,classificacao,cpf_cnpj,razao_social,nome_fantasia,email,telefone,telefone2,
  contato,inscricao_estadual,inscricao_municipal,regime_tributario,observacoes,tabela_preco_tipo,ativo,created_at,updated_at)
  ON public.clientes TO anjolav_api;
GRANT INSERT (tenant_id,tipo_pessoa,classificacao,cpf_cnpj,razao_social,nome_fantasia,email,telefone,telefone2,
  contato,inscricao_estadual,inscricao_municipal,regime_tributario,observacoes) ON public.clientes TO anjolav_api;
GRANT UPDATE (tipo_pessoa,cpf_cnpj,razao_social,nome_fantasia,email,telefone,telefone2,contato,
  inscricao_estadual,inscricao_municipal,regime_tributario,observacoes) ON public.clientes TO anjolav_api;

GRANT SELECT (id,tenant_id,cliente_id,tipo,nome,cep,logradouro,numero,complemento,bairro,cidade,uf,pais,
  latitude,longitude,principal,instrucoes,ativo,created_at,updated_at) ON public.enderecos_clientes TO anjolav_api;
GRANT INSERT (tenant_id,cliente_id,tipo,nome,cep,logradouro,numero,complemento,bairro,cidade,uf,pais,
  latitude,longitude,principal,instrucoes) ON public.enderecos_clientes TO anjolav_api;
GRANT UPDATE (tipo,nome,cep,logradouro,numero,complemento,bairro,cidade,uf,pais,latitude,longitude,principal,instrucoes)
  ON public.enderecos_clientes TO anjolav_api;

DO $privileges$
BEGIN
  IF EXISTS (
    SELECT FROM (VALUES
      ('public.clientes'::regclass, ARRAY['tenant_id','tipo_pessoa','classificacao','cpf_cnpj','razao_social',
        'nome_fantasia','email','telefone','telefone2','contato','inscricao_estadual','inscricao_municipal','regime_tributario','observacoes'],
        ARRAY['tipo_pessoa','cpf_cnpj','razao_social','nome_fantasia','email','telefone','telefone2','contato',
        'inscricao_estadual','inscricao_municipal','regime_tributario','observacoes']),
      ('public.enderecos_clientes'::regclass, ARRAY['tenant_id','cliente_id','tipo','nome','cep','logradouro','numero',
        'complemento','bairro','cidade','uf','pais','latitude','longitude','principal','instrucoes'],
        ARRAY['tipo','nome','cep','logradouro','numero','complemento','bairro','cidade','uf','pais','latitude','longitude','principal','instrucoes'])
    ) e(rel, ins, upd) JOIN pg_attribute a ON a.attrelid=e.rel AND a.attnum>0 AND NOT a.attisdropped
    WHERE has_column_privilege('anjolav_api',e.rel,a.attnum,'INSERT') IS DISTINCT FROM (a.attname::text=ANY(e.ins))
       OR has_column_privilege('anjolav_api',e.rel,a.attnum,'UPDATE') IS DISTINCT FROM (a.attname::text=ANY(e.upd))
       OR has_table_privilege('anjolav_api',e.rel,'DELETE,TRUNCATE,TRIGGER,SELECT')
  ) OR has_table_privilege('anjolav_api','private.pdv_cliente_termos','DELETE,TRUNCATE,TRIGGER')
    OR has_any_column_privilege('anjolav_api','private.pdv_cliente_termos','INSERT,UPDATE')
    OR EXISTS (
      SELECT FROM pg_roles r
      WHERE r.rolname IN ('anjolav_customer_duplicate_owner','anjolav_customer_index_owner','anjolav_customer_price_owner')
        AND (r.rolsuper OR r.rolbypassrls OR r.rolcanlogin OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication
          OR EXISTS (SELECT FROM pg_auth_members m WHERE r.oid IN (m.roleid,m.member))
          OR EXISTS (SELECT FROM pg_namespace n WHERE n.nspname IN ('public','private','auth') AND has_schema_privilege(r.oid,n.oid,'CREATE')))
    ) THEN
    RAISE EXCEPTION 'Privilégios de cadastro mais amplos que o esperado';
  END IF;
END
$privileges$;

-- Fingerprint the reviewed, installed contract. The API checks it inside its
-- own transaction before touching either table. Later drift fails closed.
CREATE FUNCTION private.customer_write_signature_dev() RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $fn$
  WITH rels AS (
    SELECT oid, relname, relowner, relrowsecurity, relforcerowsecurity, relacl FROM pg_class
    WHERE oid IN ('public.clientes'::regclass, 'public.enderecos_clientes'::regclass, 'private.pdv_cliente_termos'::regclass,
      'public.tenant_memberships'::regclass, 'public.tenants'::regclass, 'public.platform_administrators'::regclass,
      'public.tenant_security_settings'::regclass, 'public.area_permissoes'::regclass,
      'public.funcionarios'::regclass, 'public.modulo_permissoes'::regclass)
  ), triggers AS (
    SELECT t.* FROM pg_trigger t JOIN rels r ON r.oid=t.tgrelid
    WHERE NOT t.tgisinternal AND (r.relname='pdv_cliente_termos'
      OR (r.relname IN ('clientes','enderecos_clientes') AND t.tgtype & 20 <> 0))
  ), functions AS (
    SELECT p.* FROM pg_proc p
    WHERE p.oid IN (SELECT tgfoid FROM triggers)
       OR p.oid IN ('private.client_name_key(text)'::regprocedure, 'private.client_phone_key(text)'::regprocedure,
                    'private.pdv_chaves_cliente(text,text,text,text,text,text)'::regprocedure,
                    'private.pdv_normalizar_termo(text)'::regprocedure, 'private.customer_address_scope_dev(uuid,uuid,text)'::regprocedure)
  ), parts AS (
    SELECT jsonb_build_array(r.relname,r.relowner::regrole::text,r.relrowsecurity,r.relforcerowsecurity,r.relacl) AS part FROM rels r
    UNION ALL SELECT jsonb_build_array('schema',n.nspname,n.nspowner::regrole::text,n.nspacl)
      FROM pg_namespace n WHERE n.nspname IN ('public','private','auth')
    UNION ALL SELECT jsonb_build_array(r.relname,a.attname,a.attnotnull,a.attacl,pg_get_expr(d.adbin,d.adrelid))
      FROM rels r JOIN pg_attribute a ON a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped
      LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    UNION ALL SELECT jsonb_build_array(r.relname,c.conname,c.convalidated,pg_get_constraintdef(c.oid))
      FROM rels r JOIN pg_constraint c ON c.conrelid=r.oid
    UNION ALL SELECT jsonb_build_array(i.indisvalid,pg_get_indexdef(i.indexrelid))
      FROM pg_index i WHERE i.indexrelid IN ('public.uq_clientes_tenant_documento'::regclass, 'public.enderecos_clientes_one_active_primary'::regclass)
    UNION ALL SELECT jsonb_build_array(r.relname,p.polname,p.polcmd,p.polpermissive,
        ARRAY(SELECT CASE WHEN role=0 THEN 'PUBLIC' ELSE role::regrole::text END FROM unnest(p.polroles) role ORDER BY 1),
        pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid))
      FROM rels r JOIN pg_policy p ON p.polrelid=r.oid
    UNION ALL SELECT jsonb_build_array(t.tgenabled,pg_get_triggerdef(t.oid)) FROM triggers t
    UNION ALL SELECT jsonb_build_array(r.relname,c.conname,t.tgtype,t.tgenabled)
      FROM rels r JOIN pg_constraint c ON c.conrelid=r.oid AND c.contype='f'
      JOIN pg_trigger t ON t.tgconstraint=c.oid AND t.tgisinternal
    UNION ALL SELECT jsonb_build_array(pg_get_functiondef(p.oid),p.proowner::regrole::text,p.proacl) FROM functions p
    UNION ALL SELECT jsonb_build_array(r.rolname,r.rolsuper,r.rolinherit,r.rolbypassrls,r.rolcanlogin,r.rolcreaterole,r.rolcreatedb,r.rolreplication,
        ARRAY(SELECT jsonb_build_array(m.roleid::regrole::text,m.inherit_option,m.set_option,m.admin_option)
              FROM pg_auth_members m WHERE m.member=r.oid ORDER BY 1),
        ARRAY(SELECT jsonb_build_array(m.member::regrole::text,m.inherit_option,m.set_option,m.admin_option)
              FROM pg_auth_members m WHERE m.roleid=r.oid ORDER BY 1),
        ARRAY(SELECT n.nspname FROM pg_namespace n WHERE n.nspname IN ('public','private','auth')
              AND has_schema_privilege(r.oid,n.oid,'CREATE') ORDER BY 1))
      FROM pg_roles r WHERE r.rolname IN ('anjolav_api','authenticated','anjolav_acl_quarantine','anjolav_context_owner',
        'anjolav_customer_duplicate_owner','anjolav_customer_index_owner','anjolav_customer_price_owner')
  )
  SELECT md5(string_agg(part::text, E'\n' ORDER BY part::text COLLATE "C")) FROM parts
$fn$;
REVOKE ALL ON FUNCTION private.customer_write_signature_dev() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.customer_write_signature_dev() TO anjolav_api;

DO $ready$
BEGIN
  EXECUTE format(
    'CREATE FUNCTION private.customer_write_ready_dev() RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS %L',
    format('SELECT private.customer_write_signature_dev() = %L',private.customer_write_signature_dev())
  );
END
$ready$;
REVOKE ALL ON FUNCTION private.customer_write_ready_dev() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.customer_write_ready_dev() TO anjolav_api;

COMMIT;
