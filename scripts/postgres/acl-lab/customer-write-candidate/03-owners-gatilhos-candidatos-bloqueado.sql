\set ON_ERROR_STOP on
-- PROPOSTA NÃO EXECUTÁVEL. Não substituir o trigger existente ou alterar
-- quarentena até auditar TODOS os sete triggers, corpos, owners e dependências.
DO $$ BEGIN RAISE EXCEPTION 'BLOQUEADO: inventário, revisão e validação transacional pendentes'; END $$;
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
SET LOCAL search_path=pg_catalog;
DO $guard$
BEGIN
  IF current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$' OR
     current_setting('anjolav.acl_clone_guard',true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO' THEN
    RAISE EXCEPTION 'Exige clone descartável identificado independentemente';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anjolav_customer_duplicate_owner','anjolav_customer_index_owner')) THEN
    RAISE EXCEPTION 'Owner candidato já existe; não reutilizar';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname='clientes' AND c.relkind='r' AND c.relrowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='private' AND c.relname='pdv_cliente_termos' AND c.relkind='r' AND c.relrowsecurity) THEN
    RAISE EXCEPTION 'Tabelas ou RLS ausentes';
  END IF;
  -- Esta proposta ainda NÃO verifica lista exata de 7 triggers, hash/owner de
  -- cada dependência, policies herdadas, FK, índices e todos os privilégios.
  -- Não remover o primeiro bloqueio sem implementar esses guardas e ensaios.
END
$guard$;

CREATE ROLE anjolav_customer_duplicate_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
CREATE ROLE anjolav_customer_index_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
GRANT USAGE ON SCHEMA public,private,auth TO anjolav_customer_duplicate_owner,anjolav_customer_index_owner;
-- Apenas temporário e transacional para atribuir ownership. Estas roles não
-- podem ter login, membros, pertencimento a roles nem ownership de tabelas.
GRANT CREATE ON SCHEMA private TO anjolav_customer_duplicate_owner,anjolav_customer_index_owner;
GRANT EXECUTE ON FUNCTION auth.uid(), private.current_tenant_id(), private.has_any_module_access(text[]), private.can_access_area(text)
 TO anjolav_customer_duplicate_owner,anjolav_customer_index_owner;
GRANT EXECUTE ON FUNCTION private.client_name_key(text), private.client_phone_key(text) TO anjolav_customer_duplicate_owner;
GRANT EXECUTE ON FUNCTION private.pdv_chaves_cliente(text,text,text,text,text,text), private.pdv_normalizar_termo(text) TO anjolav_customer_index_owner;
GRANT SELECT (id,tenant_id,ativo,razao_social,telefone,telefone2) ON public.clientes TO anjolav_customer_duplicate_owner;
-- Precisa enxergar duplicidades da empresa inteira, inclusive outra área; a
-- função não retorna a linha. Esta capacidade não é concedida à API.
CREATE POLICY anjolav_customer_duplicate_owner_select ON public.clientes FOR SELECT TO anjolav_customer_duplicate_owner
 USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
   AND private.has_any_module_access(ARRAY['clientes']::text[]));

CREATE FUNCTION private.anjolav_customer_prevent_duplicate_dev()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $function$
DECLARE tenant uuid; name_key text; phone1 text; phone2 text;
BEGIN
  IF TG_TABLE_SCHEMA<>'public' OR TG_TABLE_NAME<>'clientes' OR TG_OP NOT IN ('INSERT','UPDATE') THEN
    RAISE EXCEPTION 'Operação inválida' USING ERRCODE='42501';
  END IF;
  tenant := private.current_tenant_id();
  IF auth.uid() IS NULL OR tenant IS NULL OR NEW.tenant_id IS DISTINCT FROM tenant
     OR NOT coalesce(private.has_any_module_access(ARRAY['clientes']::text[]),false)
     OR NOT coalesce(private.can_access_area(NEW.classificacao),false) THEN
    RAISE EXCEPTION 'Operação não autorizada' USING ERRCODE='42501';
  END IF;
  IF NEW.id IS NULL OR NEW.ativo IS NULL THEN RAISE EXCEPTION 'Identidade inválida' USING ERRCODE='22023'; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.tenant_id IS DISTINCT FROM NEW.tenant_id OR OLD.id IS DISTINCT FROM NEW.id THEN
      RAISE EXCEPTION 'Alteração de vínculo recusada' USING ERRCODE='42501';
    END IF;
  END IF;
  IF NOT NEW.ativo THEN RETURN NEW; END IF;
  name_key := private.client_name_key(NEW.razao_social);
  phone1 := private.client_phone_key(NEW.telefone);
  phone2 := private.client_phone_key(NEW.telefone2);
  IF (phone1<>'' AND length(phone1) NOT IN (10,11)) OR (phone2<>'' AND length(phone2) NOT IN (10,11)) THEN
    RAISE EXCEPTION 'Telefone inválido' USING ERRCODE='22023';
  END IF;
  IF name_key='' OR (phone1='' AND phone2='') THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text || ':' || name_key,0));
  IF EXISTS (SELECT 1 FROM public.clientes c WHERE c.tenant_id=tenant AND c.id<>NEW.id AND c.ativo
      AND private.client_name_key(c.razao_social)=name_key AND
      ((phone1<>'' AND phone1 IN (private.client_phone_key(c.telefone),private.client_phone_key(c.telefone2))) OR
       (phone2<>'' AND phone2 IN (private.client_phone_key(c.telefone),private.client_phone_key(c.telefone2))))) THEN
    RAISE EXCEPTION 'Cadastro indisponível para esta identidade' USING ERRCODE='23505';
  END IF;
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION private.anjolav_customer_prevent_duplicate_dev() FROM PUBLIC,anon,authenticated,anjolav_api;
ALTER FUNCTION private.anjolav_customer_prevent_duplicate_dev() OWNER TO anjolav_customer_duplicate_owner;

-- DELETE é privilégio de tabela no PostgreSQL; isolamento de linhas depende da
-- policy, das cláusulas explícitas e da proteção ao owner, não de grant de coluna.
GRANT SELECT (tenant_id,cliente_id,area), DELETE ON private.pdv_cliente_termos TO anjolav_customer_index_owner;
GRANT INSERT (tenant_id,cliente_id,area,chave) ON private.pdv_cliente_termos TO anjolav_customer_index_owner;
CREATE POLICY anjolav_customer_index_select ON private.pdv_cliente_termos FOR SELECT TO anjolav_customer_index_owner
 USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
   AND private.has_any_module_access(ARRAY['clientes']::text[]) AND private.can_access_area(area));
CREATE POLICY anjolav_customer_index_delete ON private.pdv_cliente_termos FOR DELETE TO anjolav_customer_index_owner
 USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
   AND private.has_any_module_access(ARRAY['clientes']::text[]) AND private.can_access_area(area));
CREATE POLICY anjolav_customer_index_insert ON private.pdv_cliente_termos FOR INSERT TO anjolav_customer_index_owner
 WITH CHECK (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
   AND private.has_any_module_access(ARRAY['clientes']::text[]) AND private.can_access_area(area));

CREATE FUNCTION private.anjolav_customer_index_terms_dev()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $function$
DECLARE tenant uuid; area text;
BEGIN
  IF TG_TABLE_SCHEMA<>'public' OR TG_TABLE_NAME<>'clientes' OR TG_OP NOT IN ('INSERT','UPDATE') THEN
    RAISE EXCEPTION 'Operação inválida' USING ERRCODE='42501';
  END IF;
  tenant := private.current_tenant_id();
  IF auth.uid() IS NULL OR tenant IS NULL OR NEW.tenant_id IS DISTINCT FROM tenant
     OR NOT coalesce(private.has_any_module_access(ARRAY['clientes']::text[]),false)
     OR NOT coalesce(private.can_access_area(NEW.classificacao),false) THEN
    RAISE EXCEPTION 'Operação não autorizada' USING ERRCODE='42501';
  END IF;
  IF NEW.id IS NULL OR NEW.ativo IS NULL THEN RAISE EXCEPTION 'Identidade inválida' USING ERRCODE='22023'; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.tenant_id IS DISTINCT FROM NEW.tenant_id OR OLD.id IS DISTINCT FROM NEW.id
       OR OLD.classificacao IS DISTINCT FROM NEW.classificacao THEN
      RAISE EXCEPTION 'Alteração de vínculo ou área recusada' USING ERRCODE='42501';
    END IF;
  END IF;
  IF NEW.classificacao NOT IN ('industrial','residencial','domestico') THEN
    RAISE EXCEPTION 'Área inválida' USING ERRCODE='22023';
  END IF;
  area := CASE WHEN NEW.classificacao='industrial' THEN 'industrial' ELSE 'residencial' END;
  -- O original apaga por cliente sem predicado tenant. Não reproduzir esse
  -- comportamento em owner com DELETE; NEW e OLD são verificados acima.
  IF TG_OP='UPDATE' THEN
    DELETE FROM private.pdv_cliente_termos k WHERE k.tenant_id=tenant AND k.cliente_id=NEW.id AND k.area=area;
  END IF;
  IF NEW.ativo THEN
    INSERT INTO private.pdv_cliente_termos(cliente_id,tenant_id,area,chave)
      SELECT NEW.id,tenant,area,k FROM private.pdv_chaves_cliente(NEW.razao_social,NEW.nome_fantasia,NEW.email,NEW.cpf_cnpj,NEW.telefone,NEW.telefone2) k;
  END IF;
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION private.anjolav_customer_index_terms_dev() FROM PUBLIC,anon,authenticated,anjolav_api;
ALTER FUNCTION private.anjolav_customer_index_terms_dev() OWNER TO anjolav_customer_index_owner;
REVOKE CREATE ON SCHEMA private FROM anjolav_customer_duplicate_owner,anjolav_customer_index_owner;
-- NÃO substitui triggers existentes nem transfere as quatro funções em quarentena.
-- DELETE no índice, policies e funções exigem validação de concorrência, ACL,
-- ausência de políticas permissivas extras e dependências transitivas.
ROLLBACK;
