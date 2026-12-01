-- Antes: desabilitar TODOS os chamadores, auditar dados e confirmar guard abaixo.
-- SET anjolav.pdv_replay_guard='DEV_ISOLADO_REPLAY_PDV';
-- SET anjolav.pdv_replay_rollback_guard='FUNCAO_NAO_EXPOSTA_DADOS_REVISADOS';
\set ON_ERROR_STOP on
-- Somente DEV isolado. Não cria roles, não muda ACL e não libera a função.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$
DECLARE p record;
BEGIN
 IF (current_database()<>'anjolav_dev_proprio' AND current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$')
 OR current_setting('anjolav.pdv_replay_guard',true) IS DISTINCT FROM 'DEV_ISOLADO_REPLAY_PDV'
 OR current_setting('server_version_num')::integer / 10000<>17 THEN
   RAISE EXCEPTION 'Banco, marcador ou versão incompatível'; END IF;
 IF current_user<>'anjolav_pdv_owner' OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=current_user
   AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication)
 OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=session_user AND NOT rolsuper AND NOT rolbypassrls
   AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication)
 OR EXISTS (SELECT 1 FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
   AND (pg_has_role(current_user,r.oid,'MEMBER') OR pg_has_role(session_user,r.oid,'MEMBER')))
 THEN RAISE EXCEPTION 'Executor/owner restrito ou sessão restrita indisponível'; END IF;
 SELECT f.oid,f.proowner,f.proacl,f.prosecdef,md5(pg_get_functiondef(f.oid)) AS digest INTO p
 FROM pg_proc f WHERE f.oid=to_regprocedure('public.registrar_pagamento_pdv(uuid,uuid,text,numeric,numeric,integer,text,text,text,text,text,uuid)');
 IF p.oid IS NULL OR pg_get_userbyid(p.proowner)<>'anjolav_pdv_owner' OR NOT p.prosecdef OR p.digest<>'32a1ae9fb3051c65114deb0af39558d5'
 THEN RAISE EXCEPTION 'Função, hash ou owner divergente'; END IF;
 IF EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner)
 OR (EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_api') AND has_function_privilege('anjolav_api',p.oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'Há EXECUTE fora do owner; manter função bloqueada antes da alteração'; END IF;
 IF EXISTS (SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
   LEFT JOIN pg_roles r ON r.oid=a.grantee WHERE n.nspname IN ('public','private','auth')
    AND a.privilege_type='CREATE' AND a.grantee<>n.nspowner AND (a.grantee=0 OR NOT coalesce(r.rolsuper,false)))
 OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname IN ('public','private','auth')
   AND has_schema_privilege('anjolav_pdv_owner',n.oid,'CREATE'))
 THEN RAISE EXCEPTION 'CREATE de schema inseguro'; END IF;
 -- PostgreSQL 17 requires CREATE on the target schema even for OR REPLACE.
 -- No broad schema grant is authorized: fail closed rather than executing DDL.
 IF NOT has_schema_privilege('anjolav_pdv_owner','public','CREATE') THEN
  RAISE EXCEPTION 'Bloqueado: substituir função exige CREATE no schema public'; END IF;
 IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE c.relowner=(SELECT oid FROM pg_roles WHERE rolname='anjolav_pdv_owner')
   AND c.relkind IN ('r','p','v','m','f') AND n.nspname IN ('public','private','auth','storage','app_auth'))
 THEN RAISE EXCEPTION 'Owner da função possui relação de negócio'; END IF;
END $guard$;
CREATE TEMP TABLE previous_acl AS SELECT p.oid,p.proowner,p.proacl,p.proconfig,p.prosecdef
 FROM pg_proc p WHERE p.oid=to_regprocedure('public.registrar_pagamento_pdv(uuid,uuid,text,numeric,numeric,integer,text,text,text,text,text,uuid)');
DO $confirm$
BEGIN
 IF current_setting('anjolav.pdv_replay_rollback_guard',true) IS DISTINCT FROM 'FUNCAO_NAO_EXPOSTA_DADOS_REVISADOS'
 THEN RAISE EXCEPTION 'Rollback requer bloqueio dos chamadores e revisão dos dados'; END IF;
END $confirm$;
DO $restore$
BEGIN
 EXECUTE $legacy_function$
CREATE OR REPLACE FUNCTION public.registrar_pagamento_pdv(_ordem_servico_id uuid, _caixa_id uuid, _metodo text, _valor numeric, _valor_recebido numeric, _parcelas integer, _bandeira text, _nsu text, _codigo_autorizacao text, _momento text, _idempotency_key text, _criado_por uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  v_os public.ordens_servico%ROWTYPE;
  v_caixa public.caixas%ROWTYPE;
  v_existente public.pdv_pagamentos%ROWTYPE;
  v_pagamento public.pdv_pagamentos%ROWTYPE;
  v_pago numeric(12,2);
  v_pendente numeric(12,2);
  v_recebido numeric(12,2);
  v_troco numeric(12,2);
  v_resumo jsonb;
BEGIN
  SELECT * INTO v_existente
  FROM public.pdv_pagamentos
  WHERE idempotency_key = _idempotency_key;
  IF FOUND THEN
    IF v_existente.ordem_servico_id <> _ordem_servico_id OR
       v_existente.metodo <> upper(_metodo) OR
       v_existente.valor <> round(_valor, 2) THEN
      RAISE EXCEPTION 'A chave de idempotência já pertence a outro pagamento';
    END IF;
    v_resumo := private.recalcular_pagamento_os(_ordem_servico_id);
    RETURN jsonb_build_object('paymentId', v_existente.id, 'paymentStatus', v_existente.status) || v_resumo;
  END IF;

  SELECT * INTO v_os FROM public.ordens_servico
  WHERE id = _ordem_servico_id FOR UPDATE;
  IF NOT FOUND OR v_os.origem NOT IN ('industrial', 'residencial', 'loja') OR v_os.condicao_pagamento = 'faturado' OR v_os.status = 'cancelada' THEN
    RAISE EXCEPTION 'OS inválida para recebimento';
  END IF;

  IF NOT private.pdv_actor_allowed(_criado_por,v_os.tenant_id,
    CASE WHEN v_os.origem='loja' THEN 'residencial' ELSE v_os.origem END,ARRAY['caixa']) THEN
    RAISE EXCEPTION 'Sem permissão para receber nesta área';
  END IF;
  SELECT * INTO v_caixa FROM public.caixas WHERE id = _caixa_id AND tenant_id=v_os.tenant_id FOR UPDATE;
  IF NOT FOUND OR v_caixa.status <> 'ABERTO' THEN
    RAISE EXCEPTION 'O caixa informado não está aberto';
  END IF;

  IF upper(_metodo) NOT IN ('DINHEIRO', 'PIX', 'CARTAO_CREDITO', 'CARTAO_DEBITO') THEN
    RAISE EXCEPTION 'Método manual de pagamento inválido';
  END IF;
  IF _momento NOT IN ('ENTRADA', 'RETIRADA') THEN
    RAISE EXCEPTION 'Momento do pagamento inválido';
  END IF;
  IF _parcelas IS NULL OR _parcelas < 1 OR _parcelas > 24 OR
     (upper(_metodo) <> 'CARTAO_CREDITO' AND _parcelas <> 1) THEN
    RAISE EXCEPTION 'Parcelamento inválido';
  END IF;
  IF upper(_metodo) IN ('CARTAO_CREDITO', 'CARTAO_DEBITO') AND
     nullif(trim(coalesce(_nsu, '')), '') IS NULL AND
     nullif(trim(coalesce(_codigo_autorizacao, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Informe o NSU ou o código de autorização da maquininha';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.pdv_pagamentos
    WHERE ordem_servico_id = _ordem_servico_id
      AND metodo = 'PIX'
      AND status IN ('PENDENTE', 'PROCESSANDO')
  ) THEN
    RAISE EXCEPTION 'Cancele o PIX pendente antes de registrar outro pagamento';
  END IF;

  SELECT round(coalesce(sum(valor), 0)::numeric, 2)
  INTO v_pago
  FROM public.pdv_pagamentos
  WHERE ordem_servico_id = _ordem_servico_id
    AND status IN ('CONFIRMADO', 'EM_REVISAO');
  v_pendente := round(coalesce(v_os.valor_total, 0)::numeric - v_pago, 2);

  IF _valor IS NULL OR round(_valor, 2) <= 0 OR round(_valor, 2) > v_pendente + 0.009 THEN
    RAISE EXCEPTION 'Valor inválido ou superior ao saldo da OS';
  END IF;

  v_recebido := CASE WHEN upper(_metodo) = 'DINHEIRO' THEN round(coalesce(_valor_recebido, 0), 2) ELSE NULL END;
  IF upper(_metodo) = 'DINHEIRO' AND v_recebido < round(_valor, 2) THEN
    RAISE EXCEPTION 'O valor recebido em dinheiro é insuficiente';
  END IF;
  v_troco := CASE WHEN upper(_metodo) = 'DINHEIRO' THEN v_recebido - round(_valor, 2) ELSE 0 END;

  INSERT INTO public.pdv_pagamentos (
    ordem_servico_id, caixa_id, cliente_id, metodo, momento, status,
    valor, valor_recebido, troco, parcelas, bandeira, nsu, codigo_autorizacao,
    provedor, idempotency_key, confirmado_em, criado_por
  ) VALUES (
    v_os.id, v_caixa.id, v_os.cliente_id, upper(_metodo), _momento, 'CONFIRMADO',
    round(_valor, 2), v_recebido, v_troco, _parcelas,
    nullif(left(trim(coalesce(_bandeira, '')), 50), ''),
    nullif(left(trim(coalesce(_nsu, '')), 100), ''),
    nullif(left(trim(coalesce(_codigo_autorizacao, '')), 100), ''),
    CASE WHEN upper(_metodo) = 'DINHEIRO' THEN 'MANUAL' ELSE 'TERMINAL_EXTERNO' END,
    _idempotency_key, now(), _criado_por
  ) RETURNING * INTO v_pagamento;

  INSERT INTO public.caixa_movimentacoes (
    caixa_id, tipo, valor, descricao, forma_pagamento, cliente_id,
    ordem_servico_id, pdv_pagamento_id, evento_pagamento, categoria_id, centro_custo_id
  ) VALUES (
    v_caixa.id, 'VENDA', v_pagamento.valor,
    'Recebimento OS ' || v_os.numero,
    v_pagamento.metodo, v_os.cliente_id, v_os.id, v_pagamento.id, 'CONFIRMACAO',
    (SELECT id FROM public.categorias_financeiras WHERE tenant_id=v_os.tenant_id AND nome = CASE WHEN v_os.origem='industrial' THEN 'Venda PDV Industrial' ELSE 'Venda PDV Loja' END AND tipo = 'receita' LIMIT 1),
    (SELECT id FROM public.centros_custo WHERE tenant_id=v_os.tenant_id AND nome = CASE WHEN v_os.origem='industrial' THEN 'Industrial' ELSE 'Loja' END LIMIT 1)
  );

  UPDATE public.caixas
  SET valor_vendas = valor_vendas + v_pagamento.valor,
      valor_esperado = valor_esperado + v_pagamento.valor
  WHERE id = v_caixa.id;

  v_resumo := private.recalcular_pagamento_os(v_os.id);
  RETURN jsonb_build_object(
    'paymentId', v_pagamento.id,
    'paymentStatus', v_pagamento.status,
    'change', v_pagamento.troco
  ) || v_resumo;
END;
$function$
$legacy_function$;
END $restore$;
DO $postflight$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_proc f JOIN previous_acl old ON old.oid=f.oid
  WHERE f.proowner=old.proowner AND f.proacl IS NOT DISTINCT FROM old.proacl
   AND f.proconfig IS NOT DISTINCT FROM old.proconfig AND f.prosecdef=old.prosecdef
   AND md5(pg_get_functiondef(f.oid))='4db725fe108e77452d80e1c2e18fd802') THEN
  RAISE EXCEPTION 'Definição/owner/ACL inesperado; rollback'; END IF;
END $postflight$;
COMMIT;
