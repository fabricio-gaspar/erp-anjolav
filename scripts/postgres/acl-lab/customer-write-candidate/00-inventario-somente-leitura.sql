\set ON_ERROR_STOP on
-- Executar apenas após identificação independente do cluster isolado e descartável.
-- Este inventário não lê linhas de clientes nem altera privilégios.
BEGIN READ ONLY;
SELECT current_database() AS banco, current_user AS operador;
SELECT n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) AS owner,
  row_security_active(c.oid) AS rls_ativa_para_operador
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('clientes','enderecos_clientes');
SELECT c.relname,a.attname,has_column_privilege('anjolav_api',c.oid,a.attname,'SELECT') AS pode_ler,
  has_column_privilege('anjolav_api',c.oid,a.attname,'INSERT') AS pode_inserir,
  has_column_privilege('anjolav_api',c.oid,a.attname,'UPDATE') AS pode_atualizar
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
WHERE n.nspname='public' AND c.relname IN ('clientes','enderecos_clientes') AND a.attnum>0 AND NOT a.attisdropped
ORDER BY c.relname,a.attnum;
SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
FROM pg_policies WHERE schemaname='public' AND tablename IN ('clientes','enderecos_clientes') ORDER BY tablename,policyname;
SELECT p.oid::regprocedure AS funcao,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,
  has_function_privilege('anjolav_api',p.oid,'EXECUTE') AS api_execute,
  md5(pg_get_functiondef(p.oid)) AS definicao_md5
FROM pg_proc p WHERE p.oid=to_regprocedure('private.can_access_client(uuid)');
SELECT c.relname,t.tgname,t.tgenabled,p.oid::regprocedure AS funcao,p.prosecdef,
  pg_get_userbyid(p.proowner) AS owner,md5(pg_get_functiondef(p.oid)) AS definicao_md5
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_proc p ON p.oid=t.tgfoid WHERE n.nspname='public' AND c.relname IN ('clientes','enderecos_clientes')
AND NOT t.tgisinternal ORDER BY c.relname,t.tgname;
ROLLBACK;
