-- Os blocos usam o mesmo controle de permissões, auditoria e vínculos.
-- Uma exceção desfaz todos os blocos na transação da chamada.
CREATE FUNCTION public.excluir_lote_marcado(_empresa_id uuid, _tipo text, _ids uuid[], _confirmacao text)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  total integer := cardinality(_ids);
  inicio integer;
  apagados integer := 0;
BEGIN
  IF _confirmacao IS DISTINCT FROM 'EXCLUIR' OR coalesce(total, 0) < 1
     OR array_ndims(_ids) <> 1 OR array_lower(_ids,1) <> 1
     OR (SELECT count(DISTINCT id) FROM unnest(_ids) id) <> total THEN
    RAISE EXCEPTION 'Revise os registros marcados e confirme digitando EXCLUIR.' USING ERRCODE='22023';
  END IF;
  FOR inicio IN 1..total BY 50 LOOP
    apagados := apagados + public.excluir_registros_manutencao(
      _empresa_id, _tipo, _ids[inicio:least(inicio+49,total)], _confirmacao
    );
  END LOOP;
  IF apagados IS DISTINCT FROM total THEN
    RAISE EXCEPTION 'A seleção mudou. Atualize os registros.' USING ERRCODE='40001';
  END IF;
  RETURN apagados;
END;
$$;
REVOKE ALL ON FUNCTION public.excluir_lote_marcado(uuid,text,uuid[],text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.excluir_lote_marcado(uuid,text,uuid[],text) TO authenticated;
