\set ON_ERROR_STOP on
-- CANDIDATO NÃO APLICADO/NÃO TESTADO. SOMENTE CLUSTER ACL ISOLADO.
-- Exige 01/02, revisão de ACL, RLS, contexto e triggers antes de qualquer execução.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
DO $preflight$
DECLARE t text; api oid; owner_oid oid;
BEGIN
  IF current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$'
     OR current_setting('anjolav.acl_clone_guard',true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO' THEN
    RAISE EXCEPTION 'Banco ou marcador de clone incorreto';
  END IF;
  SELECT oid INTO api FROM pg_roles WHERE rolname='anjolav_api' AND NOT rolcanlogin
    AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication;
  IF api IS NULL OR EXISTS (SELECT 1 FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls) AND pg_has_role(api,r.oid,'MEMBER')) THEN
    RAISE EXCEPTION 'Papel API ausente ou inseguro';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_stock_dev_owner') THEN
    RAISE EXCEPTION 'Owner já existe; investigar antes de reaplicar';
  END IF;
  IF to_regclass('private.anjolav_stock_scope_dev') IS NOT NULL OR to_regclass('private.anjolav_stock_audit_dev') IS NOT NULL THEN
    RAISE EXCEPTION 'Objetos de estoque já existem';
  END IF;
  FOREACH t IN ARRAY ARRAY['estoque_produtos','estoque_locais','estoque_saldos','movimentacoes_estoque'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid=to_regclass('public.'||t) AND c.relkind='r' AND c.relrowsecurity AND c.relowner<>api)
       OR has_table_privilege(api,to_regclass('public.'||t),'SELECT,INSERT,UPDATE,DELETE')
       OR has_any_column_privilege(api,to_regclass('public.'||t),'SELECT,INSERT,UPDATE') THEN
      RAISE EXCEPTION 'RLS ou ACL herdada da API incompatível na tabela %', t;
    END IF;
    -- Triggers podem executar código privilegiado mesmo sem EXECUTE direto.
    IF EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid=to_regclass('public.'||t) AND NOT g.tgisinternal AND g.tgenabled<>'D') THEN
      RAISE EXCEPTION 'Trigger de % exige auditoria e reconciliação explícita', t;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_namespace n, LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
      WHERE n.nspname IN ('private','public') AND a.grantee=0 AND a.privilege_type='CREATE')
     OR has_schema_privilege(api,'private','CREATE') OR has_schema_privilege(api,'public','CREATE') THEN
    RAISE EXCEPTION 'Schema de contexto aceita objetos não confiáveis';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES
    ('private.admin_mfa_satisfied(uuid)','f8fd89367a9850a6951b349b1b176fec',true),
    ('private.can_access_area(text)','51c2b66924596bef78f881cd6e087172',true),
    ('private.current_tenant_id()','b89b7ae3e805d8a0df19c4c75f60c2de',true),
    ('private.has_any_module_access(text[])','1e7e54e6e31d05ea1bb45e9c07049cfd',true),
    ('private.is_platform_admin(uuid)','c342b17acbeee019a82eab52ee2113ac',true),
    ('private.is_tenant_admin(uuid)','355147c5fbf91d77052861b9e5475205',true),
    ('private.is_tenant_admin_member(uuid)','5b959d6ce6e39324ae99f8678c459690',true),
    ('private.is_tenant_member(uuid)','e6b02d9842d265883fe3f83861f958fb',true),
    ('public.get_my_security_context()','31fc39d704cc5500b588bf0938cd6449',true),
    ('public.get_my_tenant_context()','cf2e223366c016935f808a534e179799',true),
    ('auth.uid()','ea3b41bf29e2ad573067939329aa088e',false),
    ('auth.jwt()','20054548ba2003f61a6bcb472175700b',false),
    ('private.current_authenticator_assurance_level()','ac079341245725b781cce356ddff0fe9',false)
  ) AS e(signature,digest,definer) LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.signature)
    WHERE p.oid IS NULL OR p.prosecdef IS DISTINCT FROM e.definer
      OR md5(pg_get_functiondef(p.oid)) IS DISTINCT FROM e.digest
      OR (e.definer AND pg_get_userbyid(p.proowner) IS DISTINCT FROM 'anjolav_context_owner')
      OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x
          WHERE x.grantee=0 AND x.privilege_type='EXECUTE')) THEN
    RAISE EXCEPTION 'Funções de contexto não correspondem ao inventário de ACL';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname='anjolav_context_owner'
    AND NOT r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole
    AND NOT r.rolcreatedb AND NOT r.rolreplication
    AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid)
    AND NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relowner=r.oid AND c.relkind IN ('r','p','v','m','f'))) THEN
    RAISE EXCEPTION 'Owner do contexto inseguro';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('private.current_tenant_id()') IS NULL
     OR to_regprocedure('private.can_access_area(text)') IS NULL OR to_regprocedure('private.has_any_module_access(text[])') IS NULL THEN
    RAISE EXCEPTION 'Funções de contexto ausentes';
  END IF;
END
$preflight$;

CREATE ROLE anjolav_stock_dev_owner NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
GRANT USAGE ON SCHEMA public,private,auth TO anjolav_stock_dev_owner;
GRANT EXECUTE ON FUNCTION auth.uid(), private.current_tenant_id(), private.can_access_area(text),
  private.has_any_module_access(text[]) TO anjolav_stock_dev_owner;

-- Cada combinação física pertence a uma única área. Sem backfill automático.
CREATE TABLE private.anjolav_stock_scope_dev (
  tenant_id uuid NOT NULL, product_id uuid NOT NULL, location_id uuid NOT NULL,
  area text NOT NULL CHECK (area IN ('industrial','residencial','central')),
  PRIMARY KEY (tenant_id,product_id,location_id),
  UNIQUE (tenant_id,product_id,location_id,area),
  FOREIGN KEY (product_id,tenant_id) REFERENCES public.estoque_produtos(id,tenant_id) ON DELETE RESTRICT,
  FOREIGN KEY (location_id,tenant_id) REFERENCES public.estoque_locais(id,tenant_id) ON DELETE RESTRICT
);
CREATE INDEX anjolav_stock_scope_dev_area_idx ON private.anjolav_stock_scope_dev(tenant_id,area,product_id,location_id);
CREATE TABLE private.anjolav_stock_audit_dev (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL, area text NOT NULL,
  product_id uuid NOT NULL, location_id uuid NOT NULL, actor_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('entrada','saida')),
  quantity numeric NOT NULL CHECK (quantity > 0), reason text NOT NULL,
  idempotency_key text NOT NULL, before_quantity numeric NOT NULL, after_quantity numeric NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,idempotency_key),
  FOREIGN KEY (tenant_id,product_id,location_id,area)
    REFERENCES private.anjolav_stock_scope_dev(tenant_id,product_id,location_id,area) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY (id) REFERENCES public.movimentacoes_estoque(id) ON DELETE RESTRICT
);
CREATE INDEX anjolav_stock_audit_dev_lookup_idx ON private.anjolav_stock_audit_dev(tenant_id,area,created_at DESC,id DESC);
REVOKE ALL ON private.anjolav_stock_scope_dev,private.anjolav_stock_audit_dev FROM PUBLIC,anjolav_api;
ALTER TABLE private.anjolav_stock_scope_dev ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.anjolav_stock_scope_dev FORCE ROW LEVEL SECURITY;
ALTER TABLE private.anjolav_stock_audit_dev ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.anjolav_stock_audit_dev FORCE ROW LEVEL SECURITY;

-- O contexto da área é definido apenas dentro de transações autenticadas. O
-- direito à área e módulo é reavaliado em todas as policies e comandos.
CREATE FUNCTION private.anjolav_stock_authorized_dev(_tenant uuid,_area text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $f$
  SELECT auth.uid() IS NOT NULL AND _tenant = private.current_tenant_id()
    AND _area IN ('industrial','residencial','central')
    AND _area = current_setting('anjolav.stock_area',true)
    AND private.can_access_area(_area)
    AND private.has_any_module_access(ARRAY['produtos']::text[])
$f$;
REVOKE ALL ON FUNCTION private.anjolav_stock_authorized_dev(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.anjolav_stock_authorized_dev(uuid,text) TO anjolav_stock_dev_owner;

CREATE POLICY stock_scope_owner ON private.anjolav_stock_scope_dev FOR SELECT TO anjolav_stock_dev_owner
 USING (private.anjolav_stock_authorized_dev(tenant_id,area));
CREATE POLICY stock_audit_owner_read ON private.anjolav_stock_audit_dev FOR SELECT TO anjolav_stock_dev_owner
 USING (private.anjolav_stock_authorized_dev(tenant_id,area));
CREATE POLICY stock_audit_owner_insert ON private.anjolav_stock_audit_dev FOR INSERT TO anjolav_stock_dev_owner
 WITH CHECK (private.anjolav_stock_authorized_dev(tenant_id,area) AND actor_id=auth.uid());
GRANT SELECT ON private.anjolav_stock_scope_dev TO anjolav_stock_dev_owner;
GRANT SELECT,INSERT ON private.anjolav_stock_audit_dev TO anjolav_stock_dev_owner;

-- Restritivas impedem que uma policy permissiva herdada amplie o owner.
CREATE POLICY stock_product_guard ON public.estoque_produtos AS RESTRICTIVE FOR ALL TO anjolav_stock_dev_owner
 USING (EXISTS (SELECT 1 FROM private.anjolav_stock_scope_dev s WHERE s.tenant_id=estoque_produtos.tenant_id AND s.product_id=estoque_produtos.id))
 WITH CHECK (EXISTS (SELECT 1 FROM private.anjolav_stock_scope_dev s WHERE s.tenant_id=estoque_produtos.tenant_id AND s.product_id=estoque_produtos.id));
CREATE POLICY stock_product_access ON public.estoque_produtos FOR ALL TO anjolav_stock_dev_owner
 USING (true) WITH CHECK (true);
CREATE POLICY stock_location_guard ON public.estoque_locais AS RESTRICTIVE FOR SELECT TO anjolav_stock_dev_owner
 USING (EXISTS (SELECT 1 FROM private.anjolav_stock_scope_dev s WHERE s.tenant_id=estoque_locais.tenant_id AND s.location_id=estoque_locais.id));
CREATE POLICY stock_location_access ON public.estoque_locais FOR SELECT TO anjolav_stock_dev_owner USING (true);
CREATE POLICY stock_balance_guard ON public.estoque_saldos AS RESTRICTIVE FOR ALL TO anjolav_stock_dev_owner
 USING (EXISTS (SELECT 1 FROM private.anjolav_stock_scope_dev s WHERE s.tenant_id=estoque_saldos.tenant_id AND s.product_id=estoque_saldos.estoque_produto_id AND s.location_id=estoque_saldos.estoque_local_id))
 WITH CHECK (EXISTS (SELECT 1 FROM private.anjolav_stock_scope_dev s WHERE s.tenant_id=estoque_saldos.tenant_id AND s.product_id=estoque_saldos.estoque_produto_id AND s.location_id=estoque_saldos.estoque_local_id));
CREATE POLICY stock_balance_access ON public.estoque_saldos FOR ALL TO anjolav_stock_dev_owner USING (true) WITH CHECK (true);
CREATE POLICY stock_movement_guard ON public.movimentacoes_estoque AS RESTRICTIVE FOR INSERT TO anjolav_stock_dev_owner
 WITH CHECK (criado_por=auth.uid() AND EXISTS (SELECT 1 FROM private.anjolav_stock_scope_dev s WHERE s.tenant_id=movimentacoes_estoque.tenant_id AND s.product_id=movimentacoes_estoque.estoque_produto_id AND s.location_id=movimentacoes_estoque.estoque_local_id));
CREATE POLICY stock_movement_access ON public.movimentacoes_estoque FOR INSERT TO anjolav_stock_dev_owner WITH CHECK (true);

GRANT SELECT (id,tenant_id,nome,categoria,unidade,ativo,quantidade_minima,quantidade_atual) ON public.estoque_produtos TO anjolav_stock_dev_owner;
GRANT UPDATE (quantidade_atual,updated_at) ON public.estoque_produtos TO anjolav_stock_dev_owner;
GRANT SELECT (id,tenant_id,codigo,nome,ativo) ON public.estoque_locais TO anjolav_stock_dev_owner;
GRANT SELECT (tenant_id,estoque_produto_id,estoque_local_id,quantidade,versao,updated_at),
 INSERT (tenant_id,estoque_produto_id,estoque_local_id,quantidade), UPDATE (quantidade,versao,updated_at)
 ON public.estoque_saldos TO anjolav_stock_dev_owner;
GRANT INSERT (id,tenant_id,estoque_produto_id,estoque_local_id,tipo,quantidade,motivo,saldo_local_anterior,
 saldo_local_posterior,natureza,idempotency_key,criado_por,local_origem_id,local_destino_id)
 ON public.movimentacoes_estoque TO anjolav_stock_dev_owner;

CREATE FUNCTION private.anjolav_stock_enter_dev(_tenant uuid,_area text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $f$
BEGIN
  IF current_user <> 'anjolav_stock_dev_owner'
    OR NOT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname=current_user
      AND NOT r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolbypassrls
      AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolreplication
      AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid))
    OR (SELECT count(*) FROM pg_class c WHERE c.oid IN (to_regclass('public.estoque_produtos'),
      to_regclass('public.estoque_locais'),to_regclass('public.estoque_saldos'),
      to_regclass('public.movimentacoes_estoque'),to_regclass('private.anjolav_stock_scope_dev'),
      to_regclass('private.anjolav_stock_audit_dev'))) <> 6
    OR EXISTS (SELECT 1 FROM pg_class c WHERE c.oid IN (to_regclass('public.estoque_produtos'),
      to_regclass('public.estoque_locais'),to_regclass('public.estoque_saldos'),
      to_regclass('public.movimentacoes_estoque'),to_regclass('private.anjolav_stock_scope_dev'),
      to_regclass('private.anjolav_stock_audit_dev')) AND (NOT c.relrowsecurity OR c.relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)))
    OR EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid IN (to_regclass('public.estoque_produtos'),
      to_regclass('public.estoque_locais'),to_regclass('public.estoque_saldos'),
      to_regclass('public.movimentacoes_estoque')) AND NOT g.tgisinternal AND g.tgenabled<>'D') THEN
    RAISE EXCEPTION 'Segurança de estoque indisponível' USING ERRCODE='55000';
  END IF;
  IF current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$' OR auth.uid() IS NULL OR _tenant IS NULL OR _tenant IS DISTINCT FROM private.current_tenant_id()
    OR _area IS NULL OR _area NOT IN ('industrial','residencial','central')
    OR private.can_access_area(_area) IS DISTINCT FROM true
    OR private.has_any_module_access(ARRAY['produtos']::text[]) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE='42501';
  END IF;
  PERFORM set_config('anjolav.stock_area',_area,true);
END $f$;
REVOKE ALL ON FUNCTION private.anjolav_stock_enter_dev(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.anjolav_stock_enter_dev(uuid,text) TO anjolav_stock_dev_owner;

CREATE FUNCTION private.anjolav_stock_search_dev(_tenant uuid,_area text,_term text,_page integer,_size integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE result jsonb;
BEGIN
  PERFORM private.anjolav_stock_enter_dev(_tenant,_area);
  IF _term IS NULL OR length(_term)>80 OR _page NOT BETWEEN 1 AND 400 OR _size NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Parâmetros inválidos'; END IF;
  WITH base AS MATERIALIZED (
    SELECT p.id AS product_id,p.nome AS product_name,p.categoria,p.unidade,p.ativo AS product_active,
      p.quantidade_minima::text AS minimum_quantity,l.id AS location_id,l.codigo AS location_code,l.nome AS location_name,
      l.ativo AS location_active,COALESCE(b.quantidade,0)::text AS quantity,COALESCE(b.versao,0) AS version
    FROM private.anjolav_stock_scope_dev s
    JOIN public.estoque_produtos p ON p.tenant_id=s.tenant_id AND p.id=s.product_id
    JOIN public.estoque_locais l ON l.tenant_id=s.tenant_id AND l.id=s.location_id
    LEFT JOIN public.estoque_saldos b ON b.tenant_id=s.tenant_id AND b.estoque_produto_id=s.product_id AND b.estoque_local_id=s.location_id
    WHERE s.tenant_id=_tenant AND s.area=_area AND (trim(_term)='' OR position(lower(_term) in lower(p.nome))>0 OR position(lower(_term) in lower(l.nome))>0)
  ), paged AS (SELECT * FROM base ORDER BY product_name,product_id,location_id LIMIT _size OFFSET (_page-1)*_size)
  SELECT jsonb_build_object('items',COALESCE((SELECT jsonb_agg(to_jsonb(paged) ORDER BY product_name,product_id,location_id) FROM paged),'[]'::jsonb),
    'total',(SELECT count(*) FROM base),'page',_page,'pageSize',_size) INTO result;
  RETURN result;
END $f$;

CREATE FUNCTION private.anjolav_stock_history_dev(_tenant uuid,_area text,_term text,_page integer,_size integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE result jsonb;
BEGIN
  PERFORM private.anjolav_stock_enter_dev(_tenant,_area);
  IF _term IS NULL OR length(_term)>80 OR _page NOT BETWEEN 1 AND 400 OR _size NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Parâmetros inválidos'; END IF;
  WITH base AS MATERIALIZED (
    SELECT a.id,a.product_id,a.location_id,a.actor_id,a.type,a.quantity::text AS quantity,a.reason,
      a.before_quantity::text AS before_quantity,a.after_quantity::text AS after_quantity,a.created_at,p.nome AS product_name
    FROM private.anjolav_stock_audit_dev a JOIN public.estoque_produtos p ON p.tenant_id=a.tenant_id AND p.id=a.product_id
    WHERE a.tenant_id=_tenant AND a.area=_area AND (trim(_term)='' OR position(lower(_term) in lower(p.nome))>0 OR position(lower(_term) in lower(a.reason))>0)
  ), paged AS (SELECT * FROM base ORDER BY created_at DESC,id DESC LIMIT _size OFFSET (_page-1)*_size)
  SELECT jsonb_build_object('items',COALESCE((SELECT jsonb_agg(to_jsonb(paged) ORDER BY created_at DESC,id DESC) FROM paged),'[]'::jsonb),
    'total',(SELECT count(*) FROM base),'page',_page,'pageSize',_size) INTO result;
  RETURN result;
END $f$;

CREATE FUNCTION private.anjolav_stock_move_dev(_tenant uuid,_area text,_product uuid,_location uuid,
 _type text,_quantity numeric,_reason text,_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE existing private.anjolav_stock_audit_dev%ROWTYPE; before_qty numeric; after_qty numeric;
 global_qty numeric; movement_id uuid; result jsonb;
BEGIN
  PERFORM private.anjolav_stock_enter_dev(_tenant,_area);
  IF _product IS NULL OR _location IS NULL OR _type IS NULL OR _type NOT IN ('entrada','saida')
    OR _quantity IS NULL OR _quantity <= 0 OR _quantity > 999999999.999 OR scale(_quantity)>3
    OR _reason IS NULL OR length(trim(_reason)) NOT BETWEEN 3 AND 500
    OR _key IS NULL OR _key !~ '^[A-Za-z0-9:._-]{8,150}$' THEN
    RAISE EXCEPTION 'Parâmetros inválidos' USING ERRCODE='22023';
  END IF;
  -- Mesmo com produtos diferentes, a mesma chave é serializada por empresa.
  PERFORM pg_advisory_xact_lock(hashtextextended(_tenant::text || ':' || _key,0));
  SELECT * INTO existing FROM private.anjolav_stock_audit_dev a
    WHERE a.tenant_id=_tenant AND a.idempotency_key=_key;
  IF FOUND THEN
    IF existing.actor_id IS DISTINCT FROM auth.uid() OR existing.area IS DISTINCT FROM _area
      OR existing.product_id IS DISTINCT FROM _product OR existing.location_id IS DISTINCT FROM _location
      OR existing.type IS DISTINCT FROM _type OR existing.quantity IS DISTINCT FROM _quantity
      OR existing.reason IS DISTINCT FROM trim(_reason) THEN
      RAISE EXCEPTION 'Chave indisponível' USING ERRCODE='P1002';
    END IF;
    RETURN jsonb_build_object('id',existing.id,'productId',existing.product_id,'locationId',existing.location_id,
      'type',existing.type,'quantity',existing.quantity::text,'before',existing.before_quantity::text,
      'after',existing.after_quantity::text,'createdAt',existing.created_at,'idempotent',true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM private.anjolav_stock_scope_dev s
      JOIN public.estoque_locais l ON l.tenant_id=s.tenant_id AND l.id=s.location_id AND l.ativo
      WHERE s.tenant_id=_tenant AND s.area=_area AND s.product_id=_product AND s.location_id=_location) THEN
    RAISE EXCEPTION 'Referência indisponível' USING ERRCODE='P1001';
  END IF;
  SELECT p.quantidade_atual INTO global_qty FROM public.estoque_produtos p
    WHERE p.tenant_id=_tenant AND p.id=_product AND p.ativo FOR UPDATE;
  IF NOT FOUND OR global_qty IS NULL THEN RAISE EXCEPTION 'Produto indisponível' USING ERRCODE='P1001'; END IF;
  INSERT INTO public.estoque_saldos(tenant_id,estoque_produto_id,estoque_local_id,quantidade)
    VALUES (_tenant,_product,_location,0) ON CONFLICT DO NOTHING;
  SELECT b.quantidade INTO before_qty FROM public.estoque_saldos b
    WHERE b.tenant_id=_tenant AND b.estoque_produto_id=_product AND b.estoque_local_id=_location FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Saldo indisponível' USING ERRCODE='P1001'; END IF;
  after_qty := before_qty + CASE WHEN _type='entrada' THEN _quantity ELSE -_quantity END;
  IF after_qty<0 OR (_type='saida' AND global_qty<_quantity) THEN
    RAISE EXCEPTION 'Saldo insuficiente' USING ERRCODE='P1001';
  END IF;
  UPDATE public.estoque_saldos SET quantidade=after_qty,versao=versao+1,updated_at=now()
    WHERE tenant_id=_tenant AND estoque_produto_id=_product AND estoque_local_id=_location;
  IF NOT FOUND THEN RAISE EXCEPTION 'Saldo indisponível' USING ERRCODE='P1001'; END IF;
  UPDATE public.estoque_produtos SET quantidade_atual=global_qty+CASE WHEN _type='entrada' THEN _quantity ELSE -_quantity END,updated_at=now()
    WHERE tenant_id=_tenant AND id=_product;
  IF NOT FOUND THEN RAISE EXCEPTION 'Produto indisponível' USING ERRCODE='P1001'; END IF;
  movement_id := gen_random_uuid();
  INSERT INTO public.movimentacoes_estoque(id,tenant_id,estoque_produto_id,estoque_local_id,tipo,quantidade,motivo,
    saldo_local_anterior,saldo_local_posterior,natureza,idempotency_key,criado_por,local_origem_id,local_destino_id)
  VALUES (movement_id,_tenant,_product,_location,_type,_quantity,trim(_reason),before_qty,after_qty,'manual',
    'core-stock:'||_key,auth.uid(),CASE WHEN _type='saida' THEN _location END,CASE WHEN _type='entrada' THEN _location END);
  INSERT INTO private.anjolav_stock_audit_dev(id,tenant_id,area,product_id,location_id,actor_id,type,quantity,reason,idempotency_key,before_quantity,after_quantity)
  VALUES (movement_id,_tenant,_area,_product,_location,auth.uid(),_type,_quantity,trim(_reason),_key,before_qty,after_qty)
  RETURNING jsonb_build_object('id',id,'productId',product_id,'locationId',location_id,'type',type,
    'quantity',quantity::text,'before',before_quantity::text,'after',after_quantity::text,'createdAt',created_at,'idempotent',false) INTO result;
  RETURN result;
END $f$;

REVOKE ALL ON FUNCTION private.anjolav_stock_search_dev(uuid,text,text,integer,integer),
 private.anjolav_stock_history_dev(uuid,text,text,integer,integer),
 private.anjolav_stock_move_dev(uuid,text,uuid,uuid,text,numeric,text,text) FROM PUBLIC;
-- O owner só recebe CREATE temporário para transferência de funções.
GRANT CREATE ON SCHEMA private TO anjolav_stock_dev_owner;
ALTER FUNCTION private.anjolav_stock_search_dev(uuid,text,text,integer,integer) OWNER TO anjolav_stock_dev_owner;
ALTER FUNCTION private.anjolav_stock_history_dev(uuid,text,text,integer,integer) OWNER TO anjolav_stock_dev_owner;
ALTER FUNCTION private.anjolav_stock_move_dev(uuid,text,uuid,uuid,text,numeric,text,text) OWNER TO anjolav_stock_dev_owner;
REVOKE CREATE ON SCHEMA private FROM anjolav_stock_dev_owner;
GRANT EXECUTE ON FUNCTION private.anjolav_stock_search_dev(uuid,text,text,integer,integer),
 private.anjolav_stock_history_dev(uuid,text,text,integer,integer),
 private.anjolav_stock_move_dev(uuid,text,uuid,uuid,text,numeric,text,text) TO anjolav_api;
DO $postflight$
DECLARE owner_oid oid;
BEGIN
 SELECT oid INTO owner_oid FROM pg_roles WHERE rolname='anjolav_stock_dev_owner' AND NOT rolcanlogin
   AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication;
 IF owner_oid IS NULL OR EXISTS (SELECT 1 FROM pg_auth_members WHERE roleid=owner_oid OR member=owner_oid)
   OR EXISTS (SELECT 1 FROM pg_class WHERE relowner=owner_oid AND relkind IN ('r','p','v','m','f'))
   OR has_schema_privilege(owner_oid,'private','CREATE')
   OR EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
      WHERE c.oid IN (to_regclass('private.anjolav_stock_scope_dev'),to_regclass('private.anjolav_stock_audit_dev'))
        AND a.grantee NOT IN (c.relowner,owner_oid))
   OR has_table_privilege('anjolav_api','private.anjolav_stock_scope_dev','SELECT,INSERT,UPDATE,DELETE')
   OR has_table_privilege('anjolav_api','private.anjolav_stock_audit_dev','SELECT,INSERT,UPDATE,DELETE') THEN
   RAISE EXCEPTION 'Owner de estoque inseguro';
 END IF;
END $postflight$;
COMMIT;
