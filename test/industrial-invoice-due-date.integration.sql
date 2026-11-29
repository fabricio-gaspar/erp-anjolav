BEGIN;
DO $test$
DECLARE
  org uuid := gen_random_uuid();
  company uuid;
  first_invoice uuid;
  due date;
BEGIN
  INSERT INTO public.tenants(id,nome,slug) VALUES(org,'Teste de prazo','prazo-'||org);
  INSERT INTO public.clientes(tenant_id,razao_social,classificacao) VALUES(org,'Cliente de teste','industrial') RETURNING id INTO company;
  INSERT INTO public.configuracoes_pagamento_cliente
    (tenant_id,cliente_id,condicao_pagamento,tipo_faturamento,dia_vencimento,prazo_apos_emissao_dias,forma_pagamento)
    VALUES(org,company,'faturado','avulso',NULL,30,NULL);
  INSERT INTO public.faturas(tenant_id,cliente_id,periodo_inicio,periodo_fim,valor_total,created_at,operation_type)
    VALUES(org,company,'2026-11-01','2026-11-15',10,'2026-12-01 01:30+00','industrial')
    RETURNING id,data_vencimento INTO first_invoice,due;
  IF due IS DISTINCT FROM DATE '2026-12-30' THEN RAISE EXCEPTION 'Prazo de 30 dias ou fuso incorreto: %',due; END IF;
  UPDATE public.configuracoes_pagamento_cliente SET prazo_apos_emissao_dias=15 WHERE cliente_id=company;
  INSERT INTO public.faturas(tenant_id,cliente_id,periodo_inicio,periodo_fim,valor_total,created_at,operation_type)
    VALUES(org,company,'2027-01-01','2027-01-15',20,'2027-01-31 15:00+00','industrial') RETURNING data_vencimento INTO due;
  IF due IS DISTINCT FROM DATE '2027-02-15' THEN RAISE EXCEPTION 'Prazo de 15 dias incorreto: %',due; END IF;
  UPDATE public.configuracoes_pagamento_cliente SET dia_vencimento=10 WHERE cliente_id=company;
  IF (SELECT prazo_apos_emissao_dias FROM public.configuracoes_pagamento_cliente WHERE cliente_id=company) IS NOT NULL THEN
    RAISE EXCEPTION 'Prazo antigo sobrepõe novo dia fixo'; END IF;
  IF (SELECT data_vencimento FROM public.faturas WHERE id=first_invoice) IS DISTINCT FROM DATE '2026-12-30' THEN
    RAISE EXCEPTION 'Vencimento de fatura existente alterado'; END IF;
  INSERT INTO public.faturas(tenant_id,cliente_id,periodo_inicio,periodo_fim,valor_total,data_vencimento,operation_type)
    VALUES(org,company,'2027-02-01','2027-02-15',10,'2027-03-10','industrial') RETURNING data_vencimento INTO due;
  IF due IS DISTINCT FROM DATE '2027-03-10' THEN RAISE EXCEPTION 'Data explícita da modalidade legada alterada'; END IF;
END;
$test$;
ROLLBACK;
SELECT 'Prazos de 15 e 30 dias, fuso da empresa, virada do mês e datas existentes validados' AS resultado;
