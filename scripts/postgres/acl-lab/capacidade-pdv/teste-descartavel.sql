\set ON_ERROR_STOP on
CREATE ROLE anjolav_capacity_reader NOLOGIN NOINHERIT;
CREATE ROLE lab_api NOLOGIN NOINHERIT;
CREATE SCHEMA private;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('lab.actor',true),'')::uuid $$;
CREATE FUNCTION private.current_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('lab.tenant',true),'')::uuid $$;
CREATE FUNCTION private.has_any_module_access(text[]) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('lab.module',true),'')='yes' $$;
CREATE FUNCTION private.can_access_area(text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('lab.area',true)=$1 $$;
CREATE TABLE public.pdv_capacidade_configuracoes (tenant_id uuid, area text, limite_carga numeric(12,3), ativo boolean);
CREATE TABLE public.pdv_capacidades_diarias (tenant_id uuid, area text, data date, limite_carga numeric(12,3), ativo boolean);
CREATE TABLE public.clientes (id uuid, tenant_id uuid, classificacao text);
CREATE TABLE public.ordens_servico (id uuid, tenant_id uuid, cliente_id uuid, data_previsao_entrega date, status text);
CREATE TABLE public.itens_ordem_servico (tenant_id uuid, ordem_servico_id uuid, quantidade numeric(12,3));
GRANT USAGE ON SCHEMA private, auth, public TO anjolav_capacity_reader,lab_api;
GRANT EXECUTE ON FUNCTION auth.uid(), private.current_tenant_id(), private.has_any_module_access(text[]), private.can_access_area(text) TO anjolav_capacity_reader;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['pdv_capacidade_configuracoes','pdv_capacidades_diarias','clientes','ordens_servico','itens_ordem_servico'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('GRANT SELECT ON public.%I TO anjolav_capacity_reader',t);
 EXECUTE format('CREATE POLICY capacity_reader_tenant ON public.%I FOR SELECT TO anjolav_capacity_reader USING (tenant_id = private.current_tenant_id())',t);
 END LOOP; END $$;
INSERT INTO public.pdv_capacidade_configuracoes VALUES
 ('00000000-0000-4000-8000-000000000001','residencial',10.5,true),
 ('00000000-0000-4000-8000-000000000001','industrial',4,true),
 ('00000000-0000-4000-8000-000000000002','residencial',100,true);
INSERT INTO public.pdv_capacidades_diarias VALUES
 ('00000000-0000-4000-8000-000000000001','residencial','2026-12-10',7,true),
 ('00000000-0000-4000-8000-000000000001','residencial','2026-12-11',99,false);
INSERT INTO public.clientes VALUES
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','domestico'),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','residencial'),
 ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','industrial'),
 ('10000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000002','domestico');
INSERT INTO public.ordens_servico VALUES
 ('20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','2026-12-10','aberta'),
 ('20000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','2026-12-10','aberta'),
 ('20000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','2026-12-10','cancelada'),
 ('20000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','2026-12-10','aberta'),
 ('20000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000004','2026-12-10','aberta');
INSERT INTO public.itens_ordem_servico SELECT tenant_id,id,CASE WHEN id='20000000-0000-4000-8000-000000000001' THEN 2.5 ELSE 3 END FROM public.ordens_servico;
\i /tmp/consulta-candidata.sql
ALTER FUNCTION private.pdv_capacity_snapshot(uuid,text,date) OWNER TO anjolav_capacity_reader;
GRANT EXECUTE ON FUNCTION private.pdv_capacity_snapshot(uuid,text,date) TO lab_api;
SET search_path=pg_catalog;
SELECT md5(pg_get_functiondef('private.pdv_capacity_snapshot(uuid,text,date)'::regprocedure)) AS digest;
SET lab.actor='30000000-0000-4000-8000-000000000001';
SET lab.tenant='00000000-0000-4000-8000-000000000001';
SET lab.module='yes';
SET lab.area='residencial';
SET ROLE lab_api;
DO $$ DECLARE s jsonb; BEGIN
 s:=private.pdv_capacity_snapshot('00000000-0000-4000-8000-000000000001','residencial','2026-12-10');
 IF (s->>'limit')::numeric<>7 OR (s->>'reserved')::numeric<>5.5 OR (s->>'available')::numeric<>1.5 THEN RAISE EXCEPTION 'soma incorreta: %',s; END IF;
 s:=private.pdv_capacity_snapshot('00000000-0000-4000-8000-000000000001','residencial','2026-12-11');
 IF (s->>'limit')::numeric<>10.5 OR (s->>'reserved')::numeric<>0 THEN RAISE EXCEPTION 'padrão incorreto: %',s; END IF;
 BEGIN PERFORM private.pdv_capacity_snapshot('00000000-0000-4000-8000-000000000002','residencial','2026-12-10'); RAISE EXCEPTION 'tenant cruzado aceito'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM private.pdv_capacity_snapshot('00000000-0000-4000-8000-000000000001','industrial','2026-12-10'); RAISE EXCEPTION 'área cruzada aceita'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
CREATE POLICY lab_restrict ON public.itens_ordem_servico AS RESTRICTIVE FOR SELECT TO anjolav_capacity_reader USING (false);
SET ROLE lab_api;
DO $$ BEGIN
 BEGIN PERFORM private.pdv_capacity_snapshot('00000000-0000-4000-8000-000000000001','residencial','2026-12-10'); RAISE EXCEPTION 'RLS parcial aceita'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DROP POLICY lab_restrict ON public.itens_ordem_servico;
SET lab.area='industrial';
SET ROLE lab_api;
DO $$ DECLARE s jsonb; BEGIN
 s:=private.pdv_capacity_snapshot('00000000-0000-4000-8000-000000000001','industrial','2026-12-10');
 IF (s->>'limit')::numeric<>4 OR (s->>'reserved')::numeric<>3 THEN RAISE EXCEPTION 'industrial incorreto: %',s; END IF;
END $$;
RESET ROLE;
UPDATE public.pdv_capacidade_configuracoes SET ativo=false WHERE area='industrial';
SET ROLE lab_api;
DO $$ DECLARE s jsonb; BEGIN
 s:=private.pdv_capacity_snapshot('00000000-0000-4000-8000-000000000001','industrial','2026-12-10');
 IF (s->>'configured')::boolean OR s->'limit'<>'null'::jsonb OR (s->>'reserved')::numeric<>0 THEN RAISE EXCEPTION 'sem padrão incorreto: %',s; END IF;
END $$;
RESET ROLE;
SET lab.module='no';
SET ROLE lab_api;
DO $$ BEGIN
 BEGIN PERFORM private.pdv_capacity_snapshot('00000000-0000-4000-8000-000000000001','industrial','2026-12-10'); RAISE EXCEPTION 'módulo negado aceito'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET lab.module='yes';
SET lab.area='residencial';
DELETE FROM public.pdv_capacidades_diarias WHERE area='residencial' AND data='2026-12-10';
INSERT INTO public.pdv_capacidades_diarias VALUES ('00000000-0000-4000-8000-000000000001','residencial','2026-12-10',2,true);
SET ROLE lab_api;
DO $$ DECLARE s jsonb; BEGIN
 s:=private.pdv_capacity_snapshot('00000000-0000-4000-8000-000000000001','residencial','2026-12-10');
 IF (s->>'reserved')::numeric<>5.5 OR (s->>'available')::numeric<>0 THEN RAISE EXCEPTION 'piso incorreto: %',s; END IF;
END $$;
RESET ROLE;
DROP POLICY capacity_reader_tenant ON public.clientes;
SET ROLE lab_api;
DO $$ BEGIN
 BEGIN PERFORM private.pdv_capacity_snapshot('00000000-0000-4000-8000-000000000001','residencial','2026-12-10'); RAISE EXCEPTION 'ausência de policy aceita'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
