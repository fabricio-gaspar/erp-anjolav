SET LOCAL lock_timeout = '3s';

-- Índice de termos no esquema privado. O cliente só é visível a quem já pode
-- consultar o cadastro de origem. A manutenção acompanha a mesma transação.
CREATE TABLE private.pdv_cliente_termos (
  cliente_id uuid NOT NULL REFERENCES public.clientes(id) ON UPDATE CASCADE ON DELETE CASCADE,
  tenant_id uuid NOT NULL,
  area text NOT NULL,
  chave text COLLATE "C" NOT NULL,
  PRIMARY KEY (tenant_id, area, chave, cliente_id)
);
CREATE INDEX pdv_cliente_termos_cliente_idx ON private.pdv_cliente_termos(cliente_id);
ALTER TABLE private.pdv_cliente_termos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.pdv_cliente_termos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON private.pdv_cliente_termos TO authenticated;
CREATE POLICY pdv_ler_termo_do_cliente ON private.pdv_cliente_termos
  FOR SELECT TO authenticated USING ((
    SELECT c.id FROM public.clientes c WHERE c.id=pdv_cliente_termos.cliente_id
      AND c.tenant_id=pdv_cliente_termos.tenant_id AND c.ativo
  ) IS NOT NULL);

CREATE FUNCTION private.pdv_normalizar_termo(valor text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = ''
AS $$ SELECT regexp_replace(lower(normalize(trim(valor), NFD)), U&'[\0300-\036f]', '', 'g') $$;

CREATE FUNCTION private.pdv_chaves_cliente(razao text, fantasia text, email text, doc text, fone text, fone2 text)
RETURNS SETOF text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = '' AS $$
  WITH nomes AS (
    SELECT private.pdv_normalizar_termo(v) AS n FROM unnest(ARRAY[razao,fantasia,email]) AS v
  ), termos AS (
    SELECT n FROM nomes UNION ALL SELECT regexp_split_to_table(n,'[[:space:]]+') FROM nomes
    UNION ALL SELECT regexp_replace(v,'[^0-9]','','g') FROM unnest(ARRAY[doc,fone,fone2]) AS v
  )
  SELECT DISTINCT left(n,120) FROM termos WHERE n <> ''
$$;

CREATE FUNCTION private.pdv_indexar_cliente() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    DELETE FROM private.pdv_cliente_termos WHERE cliente_id=OLD.id OR cliente_id=NEW.id;
  END IF;
  IF NEW.ativo AND NEW.classificacao IN ('industrial','residencial','domestico') THEN
    INSERT INTO private.pdv_cliente_termos(cliente_id,tenant_id,area,chave)
      SELECT NEW.id,NEW.tenant_id,CASE WHEN NEW.classificacao='industrial' THEN 'industrial' ELSE 'residencial' END,k
      FROM private.pdv_chaves_cliente(NEW.razao_social,NEW.nome_fantasia,NEW.email,NEW.cpf_cnpj,NEW.telefone,NEW.telefone2) k;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION private.pdv_indexar_cliente() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.pdv_chaves_cliente(text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.pdv_normalizar_termo(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.pdv_normalizar_termo(text) TO authenticated;
CREATE TRIGGER pdv_indexar_termos_cliente
AFTER INSERT OR UPDATE OF id,tenant_id,ativo,classificacao,razao_social,nome_fantasia,cpf_cnpj,telefone,telefone2,email
ON public.clientes FOR EACH ROW EXECUTE FUNCTION private.pdv_indexar_cliente();

INSERT INTO private.pdv_cliente_termos(cliente_id,tenant_id,area,chave)
  SELECT c.id,c.tenant_id,CASE WHEN c.classificacao='industrial' THEN 'industrial' ELSE 'residencial' END,k
  FROM public.clientes c CROSS JOIN LATERAL private.pdv_chaves_cliente(
    c.razao_social,c.nome_fantasia,c.email,c.cpf_cnpj,c.telefone,c.telefone2) k
  WHERE c.ativo AND c.classificacao IN ('industrial','residencial','domestico');
ANALYZE private.pdv_cliente_termos;

CREATE OR REPLACE FUNCTION public.buscar_clientes_pdv(_empresa uuid, _area text, _termo text)
RETURNS TABLE(id uuid, razao_social text, nome_fantasia text, cpf_cnpj text, telefone text, email text)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  termo text := private.pdv_normalizar_termo(_termo);
  prefixo text;
  candidato record;
  ultima_chave text;
  ultimo_id uuid;
  lidos integer;
  encontrados uuid[] := '{}';
BEGIN
  IF termo IS NULL OR length(termo) NOT BETWEEN 1 AND 120 OR _area NOT IN ('industrial','residencial') THEN RETURN; END IF;
  FOR prefixo IN
    SELECT DISTINCT v FROM unnest(ARRAY[termo,
      CASE WHEN termo ~ '^[+()0-9 ./-]+$' THEN nullif(regexp_replace(termo,'[^0-9]','','g'),'') END]) AS v
    WHERE v IS NOT NULL
  LOOP
    ultima_chave := '';
    ultimo_id := '00000000-0000-0000-0000-000000000000';
    LOOP
      lidos := 0;
      FOR candidato IN
        SELECT k.chave,k.cliente_id FROM private.pdv_cliente_termos k
        WHERE k.tenant_id=_empresa AND k.area=_area
          AND k.chave >= prefixo COLLATE "C" AND k.chave < (prefixo || U&'\+10FFFF') COLLATE "C"
          AND (k.chave,k.cliente_id) > (ultima_chave COLLATE "C",ultimo_id)
        ORDER BY k.chave,k.cliente_id LIMIT 20
      LOOP
        lidos := lidos + 1;
        ultima_chave := candidato.chave;
        ultimo_id := candidato.cliente_id;
        IF ultimo_id=ANY(encontrados) THEN CONTINUE; END IF;
        SELECT c.id,c.razao_social,c.nome_fantasia,c.cpf_cnpj,c.telefone,c.email
          INTO id,razao_social,nome_fantasia,cpf_cnpj,telefone,email
          FROM public.clientes c WHERE c.id=ultimo_id AND c.tenant_id=_empresa AND c.ativo
          AND ((_area='industrial' AND c.classificacao='industrial') OR
               (_area='residencial' AND c.classificacao IN ('domestico','residencial')));
        IF FOUND THEN
          encontrados := array_append(encontrados,id);
          RETURN NEXT;
          IF cardinality(encontrados)=20 THEN RETURN; END IF;
        END IF;
      END LOOP;
      IF lidos<20 THEN EXIT; END IF;
    END LOOP;
  END LOOP;
END
$$;
REVOKE ALL ON FUNCTION public.buscar_clientes_pdv(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buscar_clientes_pdv(uuid,text,text) TO authenticated;
