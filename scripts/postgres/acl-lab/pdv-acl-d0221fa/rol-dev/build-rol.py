from pathlib import Path
import hashlib
root=Path(__file__).resolve().parent.parent
out=root/'rol-dev'
header=(root/'pagamento-replay-dev/admin-descartavel/07-aplicar-controlado.sql').read_text().split('DO $context_surface$')[0]
close=(out/'baixa-corrigida.txt').read_text()
old=(out/'baixa-original.txt').read_text()
hash_new=hashlib.md5(close.encode()).hexdigest()
if hashlib.md5(old.encode()).hexdigest()!='832104681a90c872b6f1a3e68c334c14': raise SystemExit('corpo original divergente')
previous=(root/'pagamento-replay-dev/admin-descartavel/08-reverter-controlado.sql').read_text()
context_refs=previous[previous.index('DO $context_surface$'):previous.index('DO $preflight$')]
actor_checks=previous[previous.index('DO $actor_preflight$'):previous.index('CREATE TEMP TABLE actor_before')]
anchor="expected_acl := ARRAY[format('%I=X/%I','anjolav_context_owner','anjolav_context_owner')::aclitem,format('%I=X/%I','anjolav_pdv_owner','anjolav_context_owner')::aclitem];"
addition="\n IF EXISTS (SELECT 1 FROM unnest(p.proacl) a WHERE a=format('%I=X/%I','anjolav_pdv_baixa_owner','anjolav_context_owner')::aclitem) THEN\n  expected_acl:=array_append(expected_acl,format('%I=X/%I','anjolav_pdv_baixa_owner','anjolav_context_owner')::aclitem);\n END IF;"
actor_checks=actor_checks.replace(anchor,anchor+addition)
roles='''-- Role dedicada, sem LOGIN, memberships, propriedade de tabelas ou CREATE.
DO $role$
DECLARE r record;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_pdv_baixa_owner') THEN
   CREATE ROLE anjolav_pdv_baixa_owner NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
 END IF;
 SELECT * INTO r FROM pg_roles WHERE rolname='anjolav_pdv_baixa_owner';
 IF r.rolcanlogin OR r.rolinherit OR r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication
  OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid)
  OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relowner=r.oid AND c.relkind IN ('r','p','v','m','f','S') AND n.nspname !~ '^pg_')
  OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
    AND has_schema_privilege(r.oid,n.oid,'CREATE'))
  OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.proowner=r.oid)
 THEN RAISE EXCEPTION 'Role de baixa ausente ou insegura, ou já possui funções'; END IF;
 IF EXISTS (SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE a.grantee=r.oid AND a.is_grantable)
  OR EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE a.grantee=r.oid AND a.is_grantable)
  OR EXISTS (SELECT 1 FROM pg_attribute c CROSS JOIN LATERAL aclexplode(c.attacl) a WHERE a.grantee=r.oid AND a.is_grantable)
  OR EXISTS (SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a WHERE a.grantee=r.oid AND a.is_grantable)
 THEN RAISE EXCEPTION 'Role de baixa possui grant option'; END IF;
 IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
  AND a.grantee=r.oid AND p.oid NOT IN (to_regprocedure('auth.uid()'),to_regprocedure('private.current_tenant_id()'),
   to_regprocedure('private.has_any_module_access(text[])'),to_regprocedure('private.can_access_area(text)'),
   to_regprocedure('private.pdv_actor_allowed(uuid,uuid,text,text[])'))) THEN
  RAISE EXCEPTION 'EXECUTE adicional concedido à role de baixa'; END IF;
 IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind='S'
   AND has_sequence_privilege(r.oid,c.oid,'USAGE,SELECT,UPDATE')) THEN
  RAISE EXCEPTION 'Privilégio não solicitado em sequência'; END IF;
 IF EXISTS (SELECT 1 FROM pg_namespace n CROSS JOIN pg_roles other
  WHERE n.nspname IN ('public','private','auth') AND other.rolname<>'postgres' AND other.rolname !~ '^pg_'
    AND has_schema_privilege(other.oid,n.oid,'CREATE')) THEN
  RAISE EXCEPTION 'Schema de função privilegiada gravável por outro papel'; END IF;
END $role$;
-- Hashes fixam as dependências de autenticação e autorização, não sua execução.
DO $deps$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('auth.uid()','ea3b41bf29e2ad573067939329aa088e',false),
  ('private.current_tenant_id()','b89b7ae3e805d8a0df19c4c75f60c2de',true),
  ('private.has_any_module_access(text[])','1e7e54e6e31d05ea1bb45e9c07049cfd',true),
  ('private.can_access_area(text)','51c2b66924596bef78f881cd6e087172',true),
  ('private.pdv_actor_allowed(uuid,uuid,text,text[])','d3a96eeda8c4a8d5e02e1087e1e64a58',true)
 ) AS v(sig,digest,definer) LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_roles o ON o.oid=p.proowner
    WHERE p.oid=to_regprocedure(r.sig) AND p.prosecdef=r.definer AND md5(pg_get_functiondef(p.oid))=r.digest
     AND (NOT r.definer OR (o.rolname='anjolav_context_owner' AND NOT o.rolcanlogin AND NOT o.rolsuper
      AND NOT o.rolbypassrls AND NOT o.rolcreaterole AND NOT o.rolcreatedb AND NOT o.rolreplication
      AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=o.oid OR m.member=o.oid)))
     AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0))
  THEN RAISE EXCEPTION 'Dependência de contexto divergente: %',r.sig; END IF;
 END LOOP;
 IF has_function_privilege('anjolav_api','private.pdv_actor_allowed(uuid,uuid,text,text[])','EXECUTE') THEN
  RAISE EXCEPTION 'Helper de autorização exposto à API'; END IF;
END $deps$;
'''
policy='''-- As policies de referência compiladas permitem reconhecer execução repetida
-- sem aceitar silenciosamente uma expressão divergente.
CREATE TEMP TABLE ordens_servico(id uuid,tenant_id uuid,origem text) ON COMMIT DROP;
CREATE TEMP TABLE pdv_pagamentos(tenant_id uuid,ordem_servico_id uuid) ON COMMIT DROP;
CREATE POLICY ref_baixa_ordem ON pg_temp.ordens_servico FOR SELECT TO anjolav_pdv_baixa_owner
 USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
  AND (SELECT private.has_any_module_access(ARRAY['caixa','ordens','producao']::text[]))
  AND origem IN ('industrial','residencial','loja')
  AND private.can_access_area(CASE WHEN origem='loja' THEN 'residencial' ELSE origem END));
CREATE POLICY ref_baixa_pagamento ON pg_temp.pdv_pagamentos FOR SELECT TO anjolav_pdv_baixa_owner
 USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.ordens_servico o
    WHERE o.id=pdv_pagamentos.ordem_servico_id AND o.tenant_id=pdv_pagamentos.tenant_id));
DO $table_guard$
DECLARE r record; a record; role_oid oid := (SELECT oid FROM pg_roles WHERE rolname='anjolav_pdv_baixa_owner');
BEGIN
 FOR r IN SELECT * FROM (VALUES ('ordens_servico'),('pdv_pagamentos')) v(tab) LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid=to_regclass('public.'||r.tab) AND c.relkind IN ('r','p')
     AND c.relrowsecurity AND NOT pg_has_role(role_oid,c.relowner,'MEMBER')) THEN
   RAISE EXCEPTION 'RLS ou tabela incompatível: %',r.tab; END IF;
  IF EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=to_regclass('public.'||r.tab)
     AND (0=ANY(p.polroles) OR role_oid=ANY(p.polroles))
     AND NOT ((r.tab='ordens_servico' AND p.polname IN ('anjolav_baixa_select','anjolav_baixa_update'))
       OR (r.tab='pdv_pagamentos' AND p.polname='anjolav_baixa_select'))) THEN
   RAISE EXCEPTION 'Policy adicional aplicável ao owner de baixa: %',r.tab; END IF;
  IF has_table_privilege(role_oid,to_regclass('public.'||r.tab),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
   RAISE EXCEPTION 'ACL de tabela ampla em %',r.tab; END IF;
 END LOOP;
 -- Antes de permitir a role ser usada, outros acessos efetivos a tabelas devem
 -- permanecer inexistentes; a verificação inclui privilégios concedidos a PUBLIC.
 IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f')
  AND c.oid NOT IN (to_regclass('public.ordens_servico'),to_regclass('public.pdv_pagamentos'))
  AND (has_table_privilege(role_oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege(role_oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) THEN
  RAISE EXCEPTION 'Role de baixa tem acesso a outras relações'; END IF;
 FOR a IN SELECT c.relname, c.oid AS relid,att.attnum,att.attname
  FROM pg_class c JOIN pg_attribute att ON att.attrelid=c.oid AND att.attnum>0 AND NOT att.attisdropped
  WHERE c.oid IN (to_regclass('public.ordens_servico'),to_regclass('public.pdv_pagamentos')) LOOP
  IF (has_column_privilege(role_oid,a.relid,a.attnum,'SELECT') AND NOT (
     (a.relname='ordens_servico' AND a.attname IN ('id','tenant_id','origem','status','valor_total','data_entrega')) OR
     (a.relname='pdv_pagamentos' AND a.attname IN ('tenant_id','ordem_servico_id','status','valor'))))
   OR (has_column_privilege(role_oid,a.relid,a.attnum,'UPDATE') AND NOT
     (a.relname='ordens_servico' AND a.attname IN ('status','data_entrega','status_logistica','updated_at')))
   OR has_column_privilege(role_oid,a.relid,a.attnum,'INSERT,REFERENCES') THEN
   RAISE EXCEPTION 'Coluna não autorizada: %.%',a.relname,a.attname; END IF;
 END LOOP;
END $table_guard$;
DO $policy$
DECLARE p record; role_oid oid := (SELECT oid FROM pg_roles WHERE rolname='anjolav_pdv_baixa_owner');
BEGIN
 -- Cada policy existente deve corresponder à expressão compilada de referência.
 FOR p IN SELECT * FROM (VALUES
  ('ordens_servico','anjolav_baixa_select','r','ref_baixa_ordem'),
  ('ordens_servico','anjolav_baixa_update','w','ref_baixa_ordem'),
  ('pdv_pagamentos','anjolav_baixa_select','r','ref_baixa_pagamento')
 ) v(tab,policy,cmd,reference) LOOP
  IF EXISTS (SELECT 1 FROM pg_policy x WHERE x.polrelid=to_regclass('public.'||p.tab) AND x.polname=p.policy)
    AND NOT EXISTS (SELECT 1 FROM pg_policy x JOIN pg_policy ref
     ON ref.polrelid=to_regclass('pg_temp.'||p.tab) AND ref.polname=p.reference
     WHERE x.polrelid=to_regclass('public.'||p.tab) AND x.polname=p.policy AND x.polcmd=p.cmd
      AND x.polpermissive AND x.polroles=ARRAY[role_oid]::oid[]
      AND pg_get_expr(x.polqual,x.polrelid) IS NOT DISTINCT FROM pg_get_expr(ref.polqual,ref.polrelid)
      AND (CASE WHEN p.cmd='w' THEN pg_get_expr(x.polwithcheck,x.polrelid) IS NOT DISTINCT FROM pg_get_expr(ref.polqual,ref.polrelid)
        ELSE x.polwithcheck IS NULL END)) THEN
    RAISE EXCEPTION 'Policy já existe com definição divergente: %.%',p.tab,p.policy; END IF;
 END LOOP;
 IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.ordens_servico'::regclass AND polname='anjolav_baixa_select') THEN
  CREATE POLICY anjolav_baixa_select ON public.ordens_servico FOR SELECT TO anjolav_pdv_baixa_owner
   USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
    AND (SELECT private.has_any_module_access(ARRAY['caixa','ordens','producao']::text[]))
    AND origem IN ('industrial','residencial','loja')
    AND private.can_access_area(CASE WHEN origem='loja' THEN 'residencial' ELSE origem END));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.ordens_servico'::regclass AND polname='anjolav_baixa_update') THEN
  CREATE POLICY anjolav_baixa_update ON public.ordens_servico FOR UPDATE TO anjolav_pdv_baixa_owner
   USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
    AND (SELECT private.has_any_module_access(ARRAY['caixa','ordens','producao']::text[]))
    AND origem IN ('industrial','residencial','loja')
    AND private.can_access_area(CASE WHEN origem='loja' THEN 'residencial' ELSE origem END))
   WITH CHECK (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
    AND (SELECT private.has_any_module_access(ARRAY['caixa','ordens','producao']::text[]))
    AND origem IN ('industrial','residencial','loja')
    AND private.can_access_area(CASE WHEN origem='loja' THEN 'residencial' ELSE origem END));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.pdv_pagamentos'::regclass AND polname='anjolav_baixa_select') THEN
  CREATE POLICY anjolav_baixa_select ON public.pdv_pagamentos FOR SELECT TO anjolav_pdv_baixa_owner
   USING (tenant_id=(SELECT private.current_tenant_id()) AND (SELECT auth.uid()) IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.ordens_servico o WHERE o.id=pdv_pagamentos.ordem_servico_id AND o.tenant_id=pdv_pagamentos.tenant_id));
 END IF;
END $policy$;
GRANT USAGE ON SCHEMA public,private,auth TO anjolav_pdv_baixa_owner;
GRANT EXECUTE ON FUNCTION auth.uid(),private.current_tenant_id(),private.has_any_module_access(text[]),
 private.can_access_area(text),private.pdv_actor_allowed(uuid,uuid,text,text[]) TO anjolav_pdv_baixa_owner;
GRANT SELECT (id,tenant_id,origem,status,valor_total,data_entrega) ON public.ordens_servico TO anjolav_pdv_baixa_owner;
GRANT UPDATE (status,data_entrega,status_logistica,updated_at) ON public.ordens_servico TO anjolav_pdv_baixa_owner;
GRANT SELECT (tenant_id,ordem_servico_id,status,valor) ON public.pdv_pagamentos TO anjolav_pdv_baixa_owner;
DO $grant_postflight$
DECLARE x record; role_oid oid := (SELECT oid FROM pg_roles WHERE rolname='anjolav_pdv_baixa_owner');
BEGIN
 FOR x IN SELECT * FROM (VALUES
 ('ordens_servico','id','SELECT'),('ordens_servico','tenant_id','SELECT'),('ordens_servico','origem','SELECT'),
 ('ordens_servico','status','SELECT'),('ordens_servico','valor_total','SELECT'),('ordens_servico','data_entrega','SELECT'),
 ('ordens_servico','status','UPDATE'),('ordens_servico','data_entrega','UPDATE'),
 ('ordens_servico','status_logistica','UPDATE'),('ordens_servico','updated_at','UPDATE'),
 ('pdv_pagamentos','tenant_id','SELECT'),('pdv_pagamentos','ordem_servico_id','SELECT'),
 ('pdv_pagamentos','status','SELECT'),('pdv_pagamentos','valor','SELECT')
 ) AS v(tab,col,priv) LOOP
  IF NOT has_column_privilege(role_oid,to_regclass('public.'||x.tab),x.col,x.priv) THEN
   RAISE EXCEPTION 'Grant de coluna ausente: %.% %',x.tab,x.col,x.priv; END IF;
 END LOOP;
 FOR x IN SELECT * FROM (VALUES
  ('ordens_servico','anjolav_baixa_select','r','ref_baixa_ordem'),
  ('ordens_servico','anjolav_baixa_update','w','ref_baixa_ordem'),
  ('pdv_pagamentos','anjolav_baixa_select','r','ref_baixa_pagamento')
 ) v(tab,policy,cmd,reference) LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_policy p JOIN pg_policy ref
   ON ref.polrelid=to_regclass('pg_temp.'||x.tab) AND ref.polname=x.reference
   WHERE p.polrelid=to_regclass('public.'||x.tab) AND p.polname=x.policy AND p.polcmd=x.cmd
    AND p.polpermissive AND p.polroles=ARRAY[role_oid]::oid[]
    AND pg_get_expr(p.polqual,p.polrelid) IS NOT DISTINCT FROM pg_get_expr(ref.polqual,ref.polrelid)
    AND (CASE WHEN x.cmd='w' THEN pg_get_expr(p.polwithcheck,p.polrelid) IS NOT DISTINCT FROM pg_get_expr(ref.polqual,ref.polrelid)
      ELSE p.polwithcheck IS NULL END)) THEN
   RAISE EXCEPTION 'Policy pós-grant divergente: %.%',x.tab,x.policy; END IF;
 END LOOP;
 FOR x IN SELECT * FROM (VALUES ('auth.uid()'),('private.current_tenant_id()'),
  ('private.has_any_module_access(text[])'),('private.can_access_area(text)'),
  ('private.pdv_actor_allowed(uuid,uuid,text,text[])')) v(sig) LOOP
  IF NOT has_function_privilege(role_oid,to_regprocedure(x.sig),'EXECUTE') THEN
   RAISE EXCEPTION 'EXECUTE ausente: %',x.sig; END IF;
 END LOOP;
END $grant_postflight$;
'''
patch='''-- Somente corpos em quarentena; não transfere ownership nem concede EXECUTE.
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
  IF definition IS DISTINCT FROM desired THEN EXECUTE desired; END IF;
  IF pg_get_functiondef(to_regprocedure(f.sig)) IS DISTINCT FROM desired THEN
   RAISE EXCEPTION 'Pós-check da criação divergente: %',f.sig; END IF;
 END LOOP;
END $creation_patch$;
'''
patch+=f'''DO $close_patch$
DECLARE definition text;
BEGIN
 definition:=pg_get_functiondef(to_regprocedure('public.dar_baixa_rol_pdv(uuid)'));
 IF md5(definition)='832104681a90c872b6f1a3e68c334c14' THEN
  EXECUTE $close_definition$
{close}$close_definition$;
 ELSIF md5(definition)<>'{hash_new}' THEN
  RAISE EXCEPTION 'Definição de baixa desconhecida';
 END IF;
END $close_patch$;
'''
patch+='''DO $postflight$
BEGIN
 IF EXISTS (SELECT 1 FROM rol_before b LEFT JOIN pg_proc p ON p.oid=b.oid
  WHERE p.oid IS NULL OR p.proowner<>b.proowner OR p.proacl IS DISTINCT FROM b.proacl
   OR p.proconfig IS DISTINCT FROM b.proconfig OR p.prosecdef IS DISTINCT FROM b.prosecdef) THEN
  RAISE EXCEPTION 'Owner, OID, ACL ou configuração de função divergente'; END IF;
 IF md5(pg_get_functiondef(to_regprocedure('public.dar_baixa_rol_pdv(uuid)')))<>'{hash_new}' THEN
  RAISE EXCEPTION 'Pós-check da baixa divergente'; END IF;
 IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid IN (SELECT oid FROM rol_before)
  AND has_function_privilege('anjolav_api',p.oid,'EXECUTE')) THEN
  RAISE EXCEPTION 'Função de ROL exposta à API'; END IF;
END $postflight$;
COMMIT;
'''
(out/'01-preparar-rol-dev.sql').write_text((header+roles+context_refs+actor_checks+policy+patch).replace('{hash_new}',hash_new))
print('SQL preparado em rol-dev; hash baixa:',hash_new)
inventory=header.replace('BEGIN;\nSET LOCAL','BEGIN READ ONLY;\nSET LOCAL',1)+'''-- Metadados de criação e baixa; nenhuma linha de negócio.
WITH targets(name) AS (VALUES ('clientes'),('produtos'),('ordens_servico'),('itens_ordem_servico'),
 ('caixas'),('pdv_pagamentos'),('caixa_movimentacoes'),('lancamentos'),('itens_lancamento'),
 ('configuracoes_pagamento_cliente'),('pdv_capacidades_diarias'),('pdv_capacidade_configuracoes'),
 ('pdv_regras_comerciais'),('configuracoes_gerais'),('precos_especiais'),('audit_events'),
 ('fidelidade_configuracoes'),('fidelidade_lancamentos'))
SELECT t.name,c.oid IS NOT NULL AS existe,c.relkind,pg_get_userbyid(c.relowner) AS owner,
 c.relrowsecurity,c.relforcerowsecurity,c.relacl FROM targets t LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||t.name) ORDER BY 1;
SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies
 WHERE schemaname='public' AND tablename IN ('clientes','produtos','ordens_servico','itens_ordem_servico',
 'caixas','pdv_pagamentos','caixa_movimentacoes','lancamentos','itens_lancamento','configuracoes_pagamento_cliente',
 'pdv_capacidades_diarias','pdv_capacidade_configuracoes','pdv_regras_comerciais','configuracoes_gerais','precos_especiais',
 'audit_events','fidelidade_configuracoes','fidelidade_lancamentos') ORDER BY 1,2,3;
-- Evidência fornecida para itens_lancamento: expor eventos, condição, função e owner;
-- a consulta não pressupõe que o nome do trigger seja igual ao nome da função.
WITH esperado(item,nome_trigger,assinatura) AS (VALUES
 ('guard_linked_pdv_items',NULL::text,'private.guard_linked_pdv_items()'),
 ('auditar_registro_selecionado','auditar_registro_selecionado',NULL),
 ('enforce_row_tenant','enforce_row_tenant',NULL))
SELECT e.item,t.oid IS NOT NULL AS presente,t.tgname,t.tgenabled,
 (t.tgtype & 4)<>0 AS insert_event,(t.tgtype & 8)<>0 AS delete_event,(t.tgtype & 16)<>0 AS update_event,
 pg_get_triggerdef(t.oid) AS definicao,pg_get_expr(t.tgqual,t.tgrelid) AS condicao_when,
 p.oid::regprocedure AS funcao,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,
 md5(pg_get_functiondef(p.oid)) AS hash,p.proacl
 FROM esperado e LEFT JOIN pg_trigger t ON t.tgrelid=to_regclass('public.itens_lancamento') AND NOT t.tgisinternal
  AND ((e.assinatura IS NOT NULL AND t.tgfoid=to_regprocedure(e.assinatura))
    OR (e.assinatura IS NULL AND t.tgname=e.nome_trigger))
 LEFT JOIN pg_proc p ON p.oid=t.tgfoid ORDER BY e.item,t.tgname;
SELECT c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) AS trigger_def,
 p.oid::regprocedure AS funcao,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,p.proacl,
 md5(pg_get_functiondef(p.oid)) AS hash,pg_get_functiondef(p.oid) AS corpo
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_proc p ON p.oid=t.tgfoid WHERE n.nspname='public' AND NOT t.tgisinternal
  AND c.relname IN ('ordens_servico','itens_ordem_servico','caixas','pdv_pagamentos','caixa_movimentacoes',
  'lancamentos','itens_lancamento','audit_events','fidelidade_lancamentos') ORDER BY 1,2;
SELECT p.oid::regprocedure AS funcao,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,p.proacl,p.proconfig,
 md5(pg_get_functiondef(p.oid)) AS hash,pg_get_functiondef(p.oid) AS corpo
 FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.dar_baixa_rol_pdv(uuid)'),
 to_regprocedure('public.criar_pedido_atendimento_v2(uuid,uuid,date,boolean,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text,date,text,text,text,jsonb,numeric,boolean)'),
 to_regprocedure('public.criar_venda_pdv_com_taxa(uuid,uuid,date,boolean,numeric,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text)'),
 to_regprocedure('private.pdv_actor_allowed(uuid,uuid,text,text[])'),to_regprocedure('private.recalcular_pagamento_os(uuid)'),
 to_regprocedure('private.can_access_order(uuid)')) ORDER BY 1;
-- Dependências registradas: não incluem necessariamente chamadas escritas no corpo PL/pgSQL.
WITH funcs AS (
 SELECT p.oid FROM pg_proc p WHERE p.oid IN
  (to_regprocedure('public.dar_baixa_rol_pdv(uuid)'),
   to_regprocedure('public.criar_pedido_atendimento_v2(uuid,uuid,date,boolean,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text,date,text,text,text,jsonb,numeric,boolean)'),
   to_regprocedure('public.criar_venda_pdv_com_taxa(uuid,uuid,date,boolean,numeric,numeric,numeric,uuid,uuid,jsonb,jsonb,uuid,text)'),
   to_regprocedure('private.pdv_actor_allowed(uuid,uuid,text,text[])'),to_regprocedure('private.recalcular_pagamento_os(uuid)'),
   to_regprocedure('private.can_access_order(uuid)'))
 UNION SELECT t.tgfoid FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND NOT t.tgisinternal AND c.relname IN ('ordens_servico','itens_ordem_servico','caixas',
   'pdv_pagamentos','caixa_movimentacoes','lancamentos','itens_lancamento','audit_events','fidelidade_lancamentos')
)
SELECT f.oid::regprocedure AS funcao,d.deptype,
 pg_describe_object(d.refclassid,d.refobjid,d.refobjsubid) AS referencia
 FROM funcs f JOIN pg_depend d ON d.classid='pg_proc'::regclass AND d.objid=f.oid
 ORDER BY 1,2,3;
SELECT n.nspname,c.relname,a.attname,a.attacl,r.rolname,
 has_column_privilege(r.oid,c.oid,a.attnum,'SELECT') AS pode_ler,
 has_column_privilege(r.oid,c.oid,a.attnum,'INSERT') AS pode_inserir,
 has_column_privilege(r.oid,c.oid,a.attnum,'UPDATE') AS pode_atualizar
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
 JOIN pg_roles r ON r.rolname IN ('anjolav_api','anjolav_pdv_owner','anjolav_pdv_baixa_owner','anjolav_acl_quarantine')
 WHERE n.nspname='public' AND c.relname IN ('ordens_servico','itens_ordem_servico','pdv_pagamentos','lancamentos','itens_lancamento')
 ORDER BY r.rolname,c.relname,a.attnum;
ROLLBACK;
'''
(out/'02-inventario-transitivo.sql').write_text(inventory)
# Reversal restores only the three function bodies while they are quarantined.
# It does not revoke grants which may have predated the preparatory migration.
body_guard=patch[:patch.index('DO $creation_patch$')]
creation_forward=patch[patch.index('DO $creation_patch$'):patch.index('END $creation_patch$;')+len('END $creation_patch$;')]
forward_tail='''  IF definition IS DISTINCT FROM desired THEN EXECUTE desired; END IF;
  IF pg_get_functiondef(to_regprocedure(f.sig)) IS DISTINCT FROM desired THEN
   RAISE EXCEPTION 'Pós-check da criação divergente: %',f.sig; END IF;'''
reverse_tail='''  IF definition IS DISTINCT FROM original THEN EXECUTE original; END IF;
  IF pg_get_functiondef(to_regprocedure(f.sig)) IS DISTINCT FROM original THEN
   RAISE EXCEPTION 'Pós-check da reversão da criação divergente: %',f.sig; END IF;'''
if creation_forward.count(forward_tail)!=1:
 raise SystemExit('Bloco de reversão de criação incompatível')
creation_reverse=creation_forward.replace(forward_tail,reverse_tail)
close_reverse=f'''DO $close_reverse$
DECLARE definition text;
BEGIN
 definition:=pg_get_functiondef(to_regprocedure('public.dar_baixa_rol_pdv(uuid)'));
 IF md5(definition)='{hash_new}' THEN
  EXECUTE $close_original$
{old}$close_original$;
 ELSIF md5(definition)<>'832104681a90c872b6f1a3e68c334c14' THEN
  RAISE EXCEPTION 'Definição de baixa desconhecida';
 END IF;
END $close_reverse$;
'''
post_original=patch[patch.index('DO $postflight$'):].replace('{hash_new}','832104681a90c872b6f1a3e68c334c14')
(out/'03-reverter-corpos-rol-dev.sql').write_text(header+body_guard+creation_reverse+'\n'+close_reverse+post_original)
