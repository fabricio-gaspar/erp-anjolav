-- Na mesma sessão: SET anjolav.pdv_replay_guard='DEV_ISOLADO_REPLAY_PDV';
-- Pré-requisito: writer parado, owner especializado reconciliado, role atual restrita.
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
 IF p.oid IS NULL OR pg_get_userbyid(p.proowner)<>'anjolav_pdv_owner' OR NOT p.prosecdef OR p.digest<>'4db725fe108e77452d80e1c2e18fd802'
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
-- Valida a garantia global da chave e o formato usado pelo fingerprint.
DO $schema$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_index i ON i.indrelid=c.oid
   JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=i.indkey[0]
   WHERE c.oid='public.pdv_pagamentos'::regclass AND i.indisunique AND i.indisvalid AND i.indisready AND i.indimmediate
     AND i.indnkeyatts=1 AND i.indnatts=1 AND i.indpred IS NULL AND i.indexprs IS NULL
     AND a.attname='idempotency_key' AND a.attnotnull AND a.atttypid='text'::regtype)
 OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='public.pdv_pagamentos'::regclass
   AND a.attname='tenant_id' AND a.attnum>0 AND NOT a.attisdropped AND a.attnotnull AND a.atttypid='uuid'::regtype)
 OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='public.pdv_pagamentos'::regclass
   AND a.attname='metadata' AND a.attnum>0 AND NOT a.attisdropped AND a.attnotnull AND a.atttypid='jsonb'::regtype)
 THEN RAISE EXCEPTION 'Índice global, tenant ou metadata divergente'; END IF;
END $schema$;
DO $install$
BEGIN
 EXECUTE $dev_function$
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
  v_tenant uuid;
  v_area text;
  v_fingerprint text;
  v_replay_status text;
BEGIN
  -- Actor and tenant are checked before looking up an idempotency key.
  v_tenant := private.current_tenant_id();
  IF auth.uid() IS NULL OR _criado_por IS NULL OR auth.uid() IS DISTINCT FROM _criado_por
     OR v_tenant IS NULL THEN
    RAISE EXCEPTION 'Acesso ao pagamento negado' USING ERRCODE='42501';
  END IF;
  IF _idempotency_key IS NULL OR _idempotency_key !~ '^[A-Za-z0-9:._-]{8,220}$'
     OR _ordem_servico_id IS NULL OR _caixa_id IS NULL THEN
    RAISE EXCEPTION 'Parâmetros de pagamento inválidos' USING ERRCODE='22023';
  END IF;
  SELECT o.id,o.tenant_id,o.origem,o.condicao_pagamento,o.status,o.valor_total,o.cliente_id,o.numero
    INTO v_os.id,v_os.tenant_id,v_os.origem,v_os.condicao_pagamento,v_os.status,v_os.valor_total,v_os.cliente_id,v_os.numero
    FROM public.ordens_servico o WHERE o.id=_ordem_servico_id AND o.tenant_id=v_tenant FOR UPDATE;
  IF NOT FOUND OR coalesce(v_os.origem,'') NOT IN ('industrial','residencial','loja') THEN
    RAISE EXCEPTION 'Acesso ao pagamento negado' USING ERRCODE='42501';
  END IF;
  v_area := CASE WHEN v_os.origem='loja' THEN 'residencial' ELSE v_os.origem END;
  IF private.has_any_module_access(ARRAY['caixa']::text[]) IS DISTINCT FROM true
     OR private.can_access_area(v_area) IS DISTINCT FROM true
     OR private.pdv_actor_allowed(_criado_por,v_tenant,v_area,ARRAY['caixa']::text[]) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Acesso ao pagamento negado' USING ERRCODE='42501';
  END IF;
  SELECT c.id,c.status INTO v_caixa.id,v_caixa.status FROM public.caixas c
   WHERE c.id=_caixa_id AND c.tenant_id=v_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Acesso ao pagamento negado' USING ERRCODE='42501'; END IF;

  IF _metodo IS NULL OR upper(_metodo) NOT IN ('DINHEIRO', 'PIX', 'CARTAO_CREDITO', 'CARTAO_DEBITO') THEN
    RAISE EXCEPTION 'Método manual de pagamento inválido';
  END IF;
  IF _momento IS NULL OR _momento NOT IN ('ENTRADA', 'RETIRADA') THEN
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
  IF _valor IS NULL OR _valor::text IN ('NaN','Infinity','-Infinity') OR round(_valor,2)<=0
     OR round(_valor,2)>9999999.99 OR (_valor_recebido IS NOT NULL
       AND _valor_recebido::text IN ('NaN','Infinity','-Infinity')) THEN
    RAISE EXCEPTION 'Valor de pagamento inválido' USING ERRCODE='22023';
  END IF;
  v_recebido := CASE WHEN upper(_metodo)='DINHEIRO' THEN round(coalesce(_valor_recebido,0),2) ELSE NULL END;
  IF upper(_metodo)='DINHEIRO' AND (v_recebido<round(_valor,2) OR v_recebido>9999999.99) THEN
    RAISE EXCEPTION 'Valor recebido inválido' USING ERRCODE='22023';
  END IF;
  -- Canonical persisted semantics, versioned; no raw payment details in metadata.
  v_fingerprint := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.jsonb_build_array('anjolav.payment.v1',v_tenant,_criado_por,_ordem_servico_id,_caixa_id,
      upper(_metodo),round(_valor,2),v_recebido,_parcelas,
      nullif(left(trim(coalesce(_bandeira,'')),50),''),
      nullif(left(trim(coalesce(_nsu,'')),100),''),
      nullif(left(trim(coalesce(_codigo_autorizacao,'')),100),''),_momento,_idempotency_key)::text,'UTF8')),'hex');
  -- Lock ordering: order -> cash -> payment key; the outer batch locks the order before calling us.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('anjolav.payment.v1:'||_idempotency_key,0));
  SELECT p.id,p.ordem_servico_id,p.caixa_id,p.criado_por,p.metadata,p.status
    INTO v_existente.id,v_existente.ordem_servico_id,v_existente.caixa_id,v_existente.criado_por,v_existente.metadata,v_existente.status
    FROM public.pdv_pagamentos p WHERE p.tenant_id=v_tenant AND p.idempotency_key=_idempotency_key;
  IF FOUND THEN
    IF v_existente.ordem_servico_id IS DISTINCT FROM _ordem_servico_id
       OR v_existente.caixa_id IS DISTINCT FROM _caixa_id
       OR v_existente.criado_por IS DISTINCT FROM _criado_por
       OR v_existente.metadata->>'anjolav_payment_fingerprint_v1' IS DISTINCT FROM v_fingerprint THEN
      RAISE EXCEPTION 'Chave de pagamento não pode ser reutilizada' USING ERRCODE='P4A01';
    END IF;
    -- Replay is read-only: never run the updating recalculation routine here.
    SELECT round(coalesce(sum(valor),0)::numeric,2) INTO v_pago FROM public.pdv_pagamentos
     WHERE tenant_id=v_tenant AND ordem_servico_id=v_os.id AND status IN ('CONFIRMADO','EM_REVISAO');
    v_replay_status := CASE WHEN v_pago<=0 THEN 'pendente'
      WHEN v_pago+0.009>=coalesce(v_os.valor_total,0) THEN 'pago' ELSE 'parcial' END;
    RETURN jsonb_build_object('paymentId',v_existente.id,'paymentStatus',v_existente.status,
      'orderStatus',v_replay_status,'paidValue',least(v_pago,coalesce(v_os.valor_total,0)),
      'pendingValue',greatest(coalesce(v_os.valor_total,0)-v_pago,0));
  END IF;
  -- State/amount checks below apply only to new payments, not a valid replay.
  IF v_os.condicao_pagamento='faturado' OR v_os.status IN ('cancelada','cancelado','entregue') THEN
    RAISE EXCEPTION 'OS inválida para recebimento' USING ERRCODE='P4A02';
  END IF;
  IF v_caixa.status IS DISTINCT FROM 'ABERTO' THEN RAISE EXCEPTION 'O caixa informado não está aberto' USING ERRCODE='P4A02'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.pdv_pagamentos
    WHERE tenant_id=v_tenant AND ordem_servico_id = _ordem_servico_id
      AND metodo = 'PIX'
      AND status IN ('PENDENTE', 'PROCESSANDO')
  ) THEN
    RAISE EXCEPTION 'Cancele o PIX pendente antes de registrar outro pagamento';
  END IF;

  SELECT round(coalesce(sum(valor), 0)::numeric, 2)
  INTO v_pago
  FROM public.pdv_pagamentos
  WHERE tenant_id=v_tenant AND ordem_servico_id = _ordem_servico_id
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
    provedor, idempotency_key, confirmado_em, criado_por, tenant_id, metadata
  ) VALUES (
    v_os.id, v_caixa.id, v_os.cliente_id, upper(_metodo), _momento, 'CONFIRMADO',
    round(_valor, 2), v_recebido, v_troco, _parcelas,
    nullif(left(trim(coalesce(_bandeira, '')), 50), ''),
    nullif(left(trim(coalesce(_nsu, '')), 100), ''),
    nullif(left(trim(coalesce(_codigo_autorizacao, '')), 100), ''),
    CASE WHEN upper(_metodo) = 'DINHEIRO' THEN 'MANUAL' ELSE 'TERMINAL_EXTERNO' END,
    _idempotency_key, now(), _criado_por, v_tenant,
    jsonb_build_object('anjolav_payment_fingerprint_v1',v_fingerprint)
  ) RETURNING id,valor,troco,metodo,status
    INTO v_pagamento.id,v_pagamento.valor,v_pagamento.troco,v_pagamento.metodo,v_pagamento.status;

  INSERT INTO public.caixa_movimentacoes (
    caixa_id, tipo, valor, descricao, forma_pagamento, cliente_id,
    ordem_servico_id, pdv_pagamento_id, evento_pagamento, categoria_id, centro_custo_id, tenant_id
  ) VALUES (
    v_caixa.id, 'VENDA', v_pagamento.valor,
    'Recebimento OS ' || v_os.numero,
    v_pagamento.metodo, v_os.cliente_id, v_os.id, v_pagamento.id, 'CONFIRMACAO',
    (SELECT id FROM public.categorias_financeiras WHERE tenant_id=v_os.tenant_id AND nome = CASE WHEN v_os.origem='industrial' THEN 'Venda PDV Industrial' ELSE 'Venda PDV Loja' END AND tipo = 'receita' LIMIT 1),
    (SELECT id FROM public.centros_custo WHERE tenant_id=v_os.tenant_id AND nome = CASE WHEN v_os.origem='industrial' THEN 'Industrial' ELSE 'Loja' END LIMIT 1), v_tenant
  );

  UPDATE public.caixas
  SET valor_vendas = valor_vendas + v_pagamento.valor,
      valor_esperado = valor_esperado + v_pagamento.valor
  WHERE id = v_caixa.id AND tenant_id=v_tenant;

  v_resumo := private.recalcular_pagamento_os(v_os.id);
  RETURN jsonb_build_object(
    'paymentId', v_pagamento.id,
    'paymentStatus', v_pagamento.status,
    'change', v_pagamento.troco
  ) || v_resumo;
END;
$function$
$dev_function$;
END $install$;
DO $postflight$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_proc f JOIN previous_acl old ON old.oid=f.oid
  WHERE f.proowner=old.proowner AND f.proacl IS NOT DISTINCT FROM old.proacl
   AND f.proconfig IS NOT DISTINCT FROM old.proconfig AND f.prosecdef=old.prosecdef
   AND md5(pg_get_functiondef(f.oid))='32a1ae9fb3051c65114deb0af39558d5') THEN
  RAISE EXCEPTION 'Definição/owner/ACL inesperado; rollback'; END IF;
END $postflight$;
COMMIT;
