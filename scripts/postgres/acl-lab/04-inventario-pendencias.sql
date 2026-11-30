\set ON_ERROR_STOP on
-- SOMENTE LEITURA; executar futuramente apenas no laboratório isolado.
-- Exige marcador de sessão anjolav.acl_clone_guard documentado no README.
BEGIN TRANSACTION READ ONLY;
SET LOCAL search_path=pg_catalog;
SET LOCAL statement_timeout='15s';

DO $guard$
BEGIN
 IF current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$'
    OR current_setting('anjolav.acl_clone_guard',true) IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO' THEN
   RAISE EXCEPTION 'Banco ou marcador de clone incorreto';
 END IF;
END
$guard$;

-- Assinatura, tipo de retorno e ACL das funções remanescentes; não retorna prosrc.
SELECT n.nspname AS schema, p.proname AS funcao,
       pg_get_function_identity_arguments(p.oid) AS argumentos,
       pg_get_function_result(p.oid) AS retorno,
       l.lanname AS linguagem, p.provolatile AS volatilidade,
       md5(pg_get_functiondef(p.oid)) AS definicao_md5,
       p.proconfig AS configuracao, pg_get_userbyid(p.proowner) AS owner,
       COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'grantee',COALESCE(gr.rolname,'PUBLIC'),
          'grantor',COALESCE(ga.rolname,'?'),
          'privilege',a.privilege_type,'grantable',a.is_grantable)
          ORDER BY COALESCE(gr.rolname,'PUBLIC'))
         FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
         LEFT JOIN pg_roles gr ON gr.oid=a.grantee
         LEFT JOIN pg_roles ga ON ga.oid=a.grantor),'[]'::jsonb) AS acl
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang
WHERE p.prokind='f' AND p.prosecdef AND pg_get_userbyid(p.proowner)='anjolav_acl_quarantine'
ORDER BY 1,2,3;

-- Triggers não internos que ainda invocam funções em quarentena: CONTÊM NOMES,
-- não linhas. A ausência de trigger não exclui chamadas SQL ou dinâmicas.
SELECT n.nspname AS schema_da_tabela,c.relname AS tabela,t.tgname AS trigger,
       t.tgenabled AS habilitado,fn.nspname AS schema_funcao,p.proname AS funcao,
       pg_get_function_identity_arguments(p.oid) AS argumentos
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace fn ON fn.oid=p.pronamespace
WHERE NOT t.tgisinternal AND pg_get_userbyid(p.proowner)='anjolav_acl_quarantine'
ORDER BY 1,2,3;

-- Vínculos registrados no catálogo são parciais; SQL dinâmico e corpos PL/pgSQL
-- podem omitir dependências. Objeto referenciado é exibido como identificador.
SELECT n.nspname AS schema,p.proname AS funcao,pg_get_function_identity_arguments(p.oid) AS argumentos,
       d.refclassid::regclass::text AS classe_referenciada,d.refobjid AS oid_referenciado,d.deptype
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
JOIN pg_depend d ON d.classid='pg_proc'::regclass AND d.objid=p.oid
WHERE p.prokind='f' AND p.prosecdef AND pg_get_userbyid(p.proowner)='anjolav_acl_quarantine'
ORDER BY 1,2,3,4,5;

-- Dados necessários para desenhar FOR SHARE sem entregar escrita direta à API.
SELECT n.nspname,c.relname,pg_get_userbyid(c.relowner) AS owner,c.relrowsecurity,c.relforcerowsecurity,c.relacl,
       has_table_privilege('anjolav_api',c.oid,'SELECT') AS api_select_tabela,
       has_table_privilege('anjolav_api',c.oid,'UPDATE') AS api_update_tabela,
       has_any_column_privilege('anjolav_api',c.oid,'UPDATE') AS api_update_alguma_coluna
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='storage' AND c.relname='objects';
SELECT a.attname,a.attacl,
       has_column_privilege('anjolav_api',c.oid,a.attnum,'SELECT') AS api_select,
       has_column_privilege('anjolav_api',c.oid,a.attnum,'UPDATE') AS api_update
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
WHERE n.nspname='storage' AND c.relname='objects' ORDER BY a.attnum;
SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
ORDER BY policyname;
COMMIT;
