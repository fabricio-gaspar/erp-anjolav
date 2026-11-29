-- Relative terms apply to newly issued industrial invoices. Keep each due
-- date on the invoice so later configuration changes do not modify receivables.
ALTER TABLE public.configuracoes_pagamento_cliente
  ADD COLUMN prazo_apos_emissao_dias smallint
    CHECK (prazo_apos_emissao_dias IN (15, 30));

CREATE FUNCTION private.validar_prazo_apos_emissao() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.prazo_apos_emissao_dias IS NULL THEN RETURN NEW; END IF;
  IF NEW.condicao_pagamento IS DISTINCT FROM 'faturado' OR NEW.dia_vencimento IS NOT NULL
     OR EXISTS (SELECT FROM public.contratos_aluguel k WHERE k.tenant_id=NEW.tenant_id
                AND k.cliente_id=NEW.cliente_id AND k.ativo) THEN
    -- Older clients and the contract command write fixed-day terms.
    IF TG_OP = 'UPDATE' AND OLD.prazo_apos_emissao_dias IS NOT DISTINCT FROM NEW.prazo_apos_emissao_dias THEN
      NEW.prazo_apos_emissao_dias := NULL;
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'O prazo após a emissão exige condição Faturado e vencimento sem dia fixo ou contrato ativo.' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (SELECT FROM public.clientes c WHERE c.id=NEW.cliente_id
                 AND c.tenant_id=NEW.tenant_id AND c.classificacao='industrial') THEN
    RAISE EXCEPTION 'Prazo após a emissão disponível para clientes industriais.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER validar_prazo_apos_emissao BEFORE INSERT OR UPDATE ON public.configuracoes_pagamento_cliente
FOR EACH ROW EXECUTE FUNCTION private.validar_prazo_apos_emissao();

CREATE FUNCTION private.aplicar_prazo_emissao_fatura() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE prazo smallint;
BEGIN
  IF NEW.operation_type IS DISTINCT FROM 'domestico'::public.operation_type THEN
    SELECT cfg.prazo_apos_emissao_dias INTO prazo
      FROM public.configuracoes_pagamento_cliente cfg
      JOIN public.clientes c ON c.id=cfg.cliente_id AND c.tenant_id=cfg.tenant_id
      WHERE cfg.tenant_id=NEW.tenant_id AND cfg.cliente_id=NEW.cliente_id
        AND c.classificacao='industrial' AND cfg.condicao_pagamento='faturado';
    IF prazo IS NOT NULL THEN
      NEW.data_vencimento := (NEW.created_at AT TIME ZONE 'America/Sao_Paulo')::date + prazo;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_prazo_emissao_fatura BEFORE INSERT ON public.faturas
FOR EACH ROW EXECUTE FUNCTION private.aplicar_prazo_emissao_fatura();
REVOKE ALL ON FUNCTION private.aplicar_prazo_emissao_fatura(), private.validar_prazo_apos_emissao() FROM PUBLIC, anon, authenticated;
