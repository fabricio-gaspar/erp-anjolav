SET LOCAL lock_timeout = '2s';

CREATE INDEX IF NOT EXISTS clientes_domesticos_tenant_nome_id_idx
  ON public.clientes (tenant_id, razao_social, id)
  WHERE classificacao IN ('domestico', 'residencial');
