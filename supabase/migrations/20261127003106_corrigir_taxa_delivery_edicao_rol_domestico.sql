-- Clientes domésticos usam "domestico" no cadastro e "residencial" nas regras do PDV.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.cotar_entrega_edicao_rol(uuid,uuid)'::regprocedure);
  previous_lookup text := 'select classificacao into v_area from public.clientes';
  normalized_lookup text := 'select case when classificacao = ''domestico'' then ''residencial'' else classificacao end into v_area from public.clientes';
BEGIN
  IF position(previous_lookup IN definition) = 0 THEN
    RAISE EXCEPTION 'A consulta da operação na cotação do ROL mudou; revise esta migração';
  END IF;

  EXECUTE replace(definition, previous_lookup, normalized_lookup);
END;
$migration$;
