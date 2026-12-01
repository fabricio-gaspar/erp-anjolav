\set ON_ERROR_STOP on
SELECT set_config('anjolav.replay_admin_guard','LOCAL_DESCARTAVEL_REPLAY',false);
SELECT set_config('anjolav.replay_admin_system_id', :'lab_system_id',false);
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL standard_conforming_strings=on;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='120s';
DO $target$
DECLARE observed_id text;
BEGIN
 SELECT system_identifier::text INTO observed_id FROM pg_control_system();
 IF current_database() !~ '^anjolav_replay_lab_[0-9a-f]{16}$'
 OR current_setting('anjolav.replay_admin_guard',true) IS DISTINCT FROM 'LOCAL_DESCARTAVEL_REPLAY'
 OR current_setting('anjolav.replay_admin_system_id',true) IS DISTINCT FROM observed_id
 OR current_setting('server_version_num')::integer / 10000<>17
 OR session_user<>'postgres' OR current_user<>'postgres'
 OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='postgres' AND rolsuper)
 OR inet_server_addr() IS NOT NULL
 OR EXISTS (SELECT 1 FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid())
 THEN RAISE EXCEPTION 'Não é a sessão local postgres exclusiva do clone descartável vinculado'; END IF;
END $target$;
-- Somente corpos em quarentena; não transfere ownership nem concede EXECUTE.
CREATE TEMP TABLE rol_before ON COMMIT DROP AS SELECT p.oid,p.proowner,p.proacl,p.proconfig,p.prosecdef
 FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.dar_baixa_rol_pdv(uuid)'),
 to_regprocedure('public.criar_pedido_atendimento_v2(uuid,uuid,date,boolean,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text,date,text,text,text,jsonb,numeric,boolean)'),
 to_regprocedure('public.criar_venda_pdv_com_taxa(uuid,uuid,date,boolean,numeric,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text)'));
DO $body_guard$
DECLARE p record;
BEGIN
 IF (SELECT count(*) FROM rol_before)<>3 THEN RAISE EXCEPTION 'Função de criação/baixa ausente'; END IF;
 FOR p IN SELECT x.*,r.rolname,r.rolcanlogin,r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolreplication
 FROM rol_before x JOIN pg_roles r ON r.oid=x.proowner LOOP
  IF NOT p.prosecdef OR p.rolname<>'anjolav_acl_quarantine' OR p.rolcanlogin OR p.rolsuper OR p.rolbypassrls
   OR p.rolcreaterole OR p.rolcreatedb OR p.rolreplication
   OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=p.proowner OR m.member=p.proowner)
   OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner)
   OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
      AND has_schema_privilege(p.proowner,n.oid,'CREATE'))
  THEN RAISE EXCEPTION 'Função não está isolada em quarentena'; END IF;
 END LOOP;
END $body_guard$;
DO $creation_patch$
DECLARE f record; definition text; original text; desired text;
 old_fragment text; new_fragment text; sale_call text; guarded_sale_call text;
 billed_anchor text; blocked_billed_anchor text;
BEGIN
 sale_call := 'v_result := public.criar_venda_pdv_com_taxa(_cliente_id,_caixa_id,_data_previsao_entrega,_urgente,_percentual_urgencia,_valor_desconto,v_delivery_fee,_motorista_id,_veiculo_id,_itens,_pagamento,_criado_por,_idempotency_key);';
 guarded_sale_call := sale_call || $guard$
  -- anjolav_rol_replay_guard_v1: the legacy fingerprint omits outer fields.
  IF jsonb_typeof(v_result) IS DISTINCT FROM 'object'
     OR jsonb_typeof(v_result->'idempotent') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'Resultado do atendimento inválido' USING ERRCODE='P4A02';
  END IF;
  IF (v_result->>'idempotent')::boolean THEN
    RAISE EXCEPTION 'Chave já utilizada; consulte o ROL antes de repetir' USING ERRCODE='P4A01';
  END IF;$guard$;
 billed_anchor := $billed_anchor$v_condicao := coalesce(v_config->>'condicao_pagamento','retirada');$billed_anchor$;
 blocked_billed_anchor := billed_anchor || $billed_guard$
  -- anjolav_pdv_billed_guard_v1: quarantined until linked-item trigger is reconciled.
  IF v_condicao='faturado' THEN
    RAISE EXCEPTION 'Atendimento faturado indisponível no PDV DEV' USING ERRCODE='P4A03';
  END IF;$billed_guard$;
 FOR f IN SELECT * FROM (VALUES
  ('public.criar_pedido_atendimento_v2(uuid,uuid,date,boolean,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text,date,text,text,text,jsonb,numeric,boolean)',
   '16015f7da69bace3ad8ee2625ce4b9ae','v_client',true),
  ('public.criar_venda_pdv_com_taxa(uuid,uuid,date,boolean,numeric,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text)',
   '2d01ded68a5cc4e0d38290323ac4c495','v_cliente',false)
 ) v(sig,digest,client_var,is_outer) LOOP
  definition:=pg_get_functiondef(to_regprocedure(f.sig));
  old_fragment:=format('SELECT * INTO %s FROM public.clientes WHERE id = _cliente_id FOR SHARE;',f.client_var);
  new_fragment:='IF auth.uid() IS NULL OR _criado_por IS DISTINCT FROM auth.uid() OR private.current_tenant_id() IS NULL THEN '
   ||'RAISE EXCEPTION ''Acesso ao atendimento negado'' USING ERRCODE=''42501''; END IF; '
   ||format('SELECT * INTO %s FROM public.clientes WHERE id = _cliente_id AND tenant_id = private.current_tenant_id() FOR SHARE;',f.client_var);
  original:=definition;
  IF NOT f.is_outer AND position(blocked_billed_anchor IN original)>0 THEN
   IF position(blocked_billed_anchor IN replace(original,blocked_billed_anchor,''))<>0 THEN
    RAISE EXCEPTION 'Guard de faturado duplicado: %',f.sig; END IF;
   original:=replace(original,blocked_billed_anchor,billed_anchor);
  END IF;
  IF f.is_outer AND position(guarded_sale_call IN original)>0 THEN
   IF position(guarded_sale_call IN replace(original,guarded_sale_call,''))<>0 THEN
    RAISE EXCEPTION 'Guard de replay duplicado: %',f.sig; END IF;
   original:=replace(original,guarded_sale_call,sale_call);
  END IF;
  IF position(new_fragment IN original)>0 THEN
   IF position(new_fragment IN replace(original,new_fragment,''))<>0 THEN
    RAISE EXCEPTION 'Guard de ator duplicado: %',f.sig; END IF;
   original:=replace(original,new_fragment,old_fragment);
  END IF;
  IF md5(original)<>f.digest THEN RAISE EXCEPTION 'Corpo de criação divergente: %',f.sig; END IF;
  IF position(old_fragment IN original)=0 OR position(old_fragment IN replace(original,old_fragment,''))<>0 THEN
   RAISE EXCEPTION 'Âncora de ator divergente: %',f.sig; END IF;
  desired:=replace(original,old_fragment,new_fragment);
  IF f.is_outer THEN
   IF position(sale_call IN desired)=0 OR position(sale_call IN replace(desired,sale_call,''))<>0 THEN
    RAISE EXCEPTION 'Âncora de replay divergente: %',f.sig; END IF;
   desired:=replace(desired,sale_call,guarded_sale_call);
  ELSE
   IF position(billed_anchor IN desired)=0 OR position(billed_anchor IN replace(desired,billed_anchor,''))<>0 THEN
    RAISE EXCEPTION 'Âncora de faturado divergente: %',f.sig; END IF;
   desired:=replace(desired,billed_anchor,blocked_billed_anchor);
  END IF;
  IF definition IS DISTINCT FROM original THEN EXECUTE original; END IF;
  IF pg_get_functiondef(to_regprocedure(f.sig)) IS DISTINCT FROM original THEN
   RAISE EXCEPTION 'Pós-check da reversão da criação divergente: %',f.sig; END IF;
 END LOOP;
END $creation_patch$;
DO $close_reverse$
DECLARE definition text;
BEGIN
 definition:=pg_get_functiondef(to_regprocedure('public.dar_baixa_rol_pdv(uuid)'));
 IF md5(definition)='614189c3ac67ef76b29494fbf05cad3c' THEN
  EXECUTE $close_original$
CREATE OR REPLACE FUNCTION public.dar_baixa_rol_pdv(_ordem_servico_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  v_order public.ordens_servico%ROWTYPE;
  v_paid numeric(12,2);
BEGIN
  SELECT * INTO v_order FROM public.ordens_servico WHERE id = _ordem_servico_id AND tenant_id = private.current_tenant_id() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ROL não encontrado'; END IF;
  IF NOT private.has_any_module_access(ARRAY['caixa','ordens','producao']::text[]) THEN
    RAISE EXCEPTION 'Sem permissão para dar baixa no ROL';
  END IF;
  IF v_order.status IN ('entregue', 'cancelada', 'cancelado') THEN
    RAISE EXCEPTION 'Este ROL já está encerrado';
  END IF;
  SELECT coalesce(sum(valor), 0) INTO v_paid
  FROM public.pdv_pagamentos
  WHERE ordem_servico_id = v_order.id AND status IN ('CONFIRMADO', 'EM_REVISAO');
  IF v_paid + 0.009 < coalesce(v_order.valor_total, 0) THEN
    RAISE EXCEPTION 'Receba o saldo pendente antes de dar baixa neste ROL';
  END IF;
  UPDATE public.ordens_servico
  SET status = 'entregue', data_entrega = coalesce(data_entrega, current_date), status_logistica = 'entregue', updated_at = now()
  WHERE id = v_order.id;
  RETURN jsonb_build_object('id', v_order.id, 'status', 'entregue', 'dataEntrega', current_date);
END;
$function$
$close_original$;
 ELSIF md5(definition)<>'832104681a90c872b6f1a3e68c334c14' THEN
  RAISE EXCEPTION 'Definição de baixa desconhecida';
 END IF;
END $close_reverse$;
DO $postflight$
BEGIN
 IF EXISTS (SELECT 1 FROM rol_before b LEFT JOIN pg_proc p ON p.oid=b.oid
  WHERE p.oid IS NULL OR p.proowner<>b.proowner OR p.proacl IS DISTINCT FROM b.proacl
   OR p.proconfig IS DISTINCT FROM b.proconfig OR p.prosecdef IS DISTINCT FROM b.prosecdef) THEN
  RAISE EXCEPTION 'Owner, OID, ACL ou configuração de função divergente'; END IF;
 IF md5(pg_get_functiondef(to_regprocedure('public.dar_baixa_rol_pdv(uuid)')))<>'832104681a90c872b6f1a3e68c334c14' THEN
  RAISE EXCEPTION 'Pós-check da baixa divergente'; END IF;
 IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid IN (SELECT oid FROM rol_before)
  AND has_function_privilege('anjolav_api',p.oid,'EXECUTE')) THEN
  RAISE EXCEPTION 'Função de ROL exposta à API'; END IF;
END $postflight$;
COMMIT;
