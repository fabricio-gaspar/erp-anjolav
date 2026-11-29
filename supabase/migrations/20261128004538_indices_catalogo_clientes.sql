SET LOCAL lock_timeout = '2s';

CREATE INDEX IF NOT EXISTS clientes_tenant_nome_id_idx
  ON public.clientes (tenant_id, razao_social, id);
CREATE INDEX IF NOT EXISTS clientes_tenant_classe_nome_id_idx
  ON public.clientes (tenant_id, classificacao, razao_social, id);
ANALYZE public.clientes;
