\set ON_ERROR_STOP on
SELECT set_config('anjolav.replay_admin_guard','LOCAL_DESCARTAVEL_REPLAY',false);
SELECT set_config('anjolav.replay_admin_system_id', :'lab_system_id',false);
BEGIN READ ONLY;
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
-- Somente catálogos. Proteja a saída de metadados; não contém registros de negócio.
WITH facts AS (
 SELECT 'functions'::text AS kind,format('%I.%I(%s)',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)) AS object_key,
  jsonb_build_array(p.prosecdef,pg_get_userbyid(p.proowner),p.proacl::text,p.proconfig::text,md5(pg_get_functiondef(p.oid)))::text AS payload
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND p.prokind IN ('f','p')
 UNION ALL SELECT 'relations',format('%I.%I',n.nspname,c.relname),
  jsonb_build_array(c.relkind,pg_get_userbyid(c.relowner),c.relrowsecurity,c.relforcerowsecurity,c.relacl::text)::text
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f','S')
 UNION ALL SELECT 'columns',format('%I.%I.%I',n.nspname,c.relname,a.attname),
  jsonb_build_array(a.attnum,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attgenerated,a.attacl::text,pg_get_expr(d.adbin,d.adrelid))::text
 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
 WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f') AND a.attnum>0 AND NOT a.attisdropped
 UNION ALL SELECT 'policies',format('%I.%I.%I',schemaname,tablename,policyname),
  jsonb_build_array(permissive,roles::text,cmd,qual,with_check)::text FROM pg_policies WHERE schemaname !~ '^pg_' AND schemaname<>'information_schema'
 UNION ALL SELECT 'triggers',format('%I.%I.%I',n.nspname,c.relname,t.tgname),
  jsonb_build_array(t.tgenabled,pg_get_triggerdef(t.oid),pn.nspname,p.proname,md5(pg_get_functiondef(p.oid)))::text
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
 WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND NOT t.tgisinternal
 UNION ALL SELECT 'constraints',format('%I.%I.%I',n.nspname,c.relname,k.conname),jsonb_build_array(k.contype,k.convalidated,pg_get_constraintdef(k.oid))::text
 FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'indexes',format('%I.%I',schemaname,indexname),jsonb_build_array(tablename,indexdef)::text FROM pg_indexes WHERE schemaname !~ '^pg_' AND schemaname<>'information_schema'
 UNION ALL SELECT 'roles',r.rolname,jsonb_build_array(r.rolsuper,r.rolinherit,r.rolcreaterole,r.rolcreatedb,r.rolcanlogin,r.rolreplication,r.rolbypassrls,r.rolconnlimit,r.rolvaliduntil,r.rolconfig)::text FROM pg_roles r
 UNION ALL SELECT 'memberships',format('%I.%I',p.rolname,m.rolname),jsonb_build_array(pg_get_userbyid(am.grantor),am.admin_option,am.inherit_option,am.set_option)::text
 FROM pg_auth_members am JOIN pg_roles p ON p.oid=am.roleid JOIN pg_roles m ON m.oid=am.member
 UNION ALL SELECT 'schemas',n.nspname,jsonb_build_array(pg_get_userbyid(n.nspowner),n.nspacl::text)::text FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'default_acls',format('%s.%s.%s',pg_get_userbyid(d.defaclrole),coalesce(n.nspname,'<global>'),d.defaclobjtype),jsonb_build_array(d.defaclacl::text)::text
 FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' OR d.defaclnamespace=0
 UNION ALL SELECT 'extensions',e.extname,jsonb_build_array(e.extversion,n.nspname,pg_get_userbyid(e.extowner))::text FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
 UNION ALL SELECT 'views',format('%I.%I',n.nspname,c.relname),jsonb_build_array(pg_get_viewdef(c.oid,true))::text
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('v','m')
 UNION ALL SELECT 'types',format('%I.%I',n.nspname,t.typname),jsonb_build_array(t.typtype,t.typcategory,
  t.typelem::regtype::text,t.typbasetype::regtype::text,t.typnotnull,t.typdefault,pg_get_userbyid(t.typowner),t.typacl::text,
  (SELECT jsonb_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid=t.oid))::text
 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'operators',format('%I.%s(%s,%s)',n.nspname,o.oprname,o.oprleft::regtype::text,o.oprright::regtype::text),
  jsonb_build_array(o.oprresult::regtype::text,o.oprcode::regprocedure::text,pg_get_userbyid(o.oprowner),o.oprcanmerge,o.oprcanhash)::text
 FROM pg_operator o JOIN pg_namespace n ON n.oid=o.oprnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'sequences',format('%I.%I',n.nspname,c.relname),jsonb_build_array(s.seqtypid::regtype::text,
  s.seqstart,s.seqincrement,s.seqmax,s.seqmin,s.seqcache,s.seqcycle)::text
 FROM pg_sequence s JOIN pg_class c ON c.oid=s.seqrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'dependencies',pg_describe_object(d.classid,d.objid,d.objsubid)||' -> '||pg_describe_object(d.refclassid,d.refobjid,d.refobjsubid),
  jsonb_build_array(d.deptype)::text FROM pg_depend d JOIN pg_proc p ON d.classid='pg_proc'::regclass AND d.objid=p.oid
 JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
), categories(kind) AS (VALUES ('functions'),('relations'),('columns'),('policies'),('triggers'),('constraints'),('indexes'),
 ('roles'),('memberships'),('schemas'),('default_acls'),('extensions'),('dependencies'),('views'),('types'),('operators'),('sequences'))
SELECT kind,object_key,payload FROM facts ORDER BY kind,object_key;
SELECT n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) AS args,
 pg_get_functiondef(p.oid) AS definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND p.prokind IN ('f','p')
 ORDER BY 1,2,3;
SELECT format('%s %s',kind,digest) AS candidato_revisao FROM (
WITH facts AS (
 SELECT 'functions'::text AS kind,format('%I.%I(%s)',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)) AS object_key,
  jsonb_build_array(p.prosecdef,pg_get_userbyid(p.proowner),p.proacl::text,p.proconfig::text,md5(pg_get_functiondef(p.oid)))::text AS payload
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND p.prokind IN ('f','p')
 UNION ALL SELECT 'relations',format('%I.%I',n.nspname,c.relname),
  jsonb_build_array(c.relkind,pg_get_userbyid(c.relowner),c.relrowsecurity,c.relforcerowsecurity,c.relacl::text)::text
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f','S')
 UNION ALL SELECT 'columns',format('%I.%I.%I',n.nspname,c.relname,a.attname),
  jsonb_build_array(a.attnum,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attgenerated,a.attacl::text,pg_get_expr(d.adbin,d.adrelid))::text
 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
 WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f') AND a.attnum>0 AND NOT a.attisdropped
 UNION ALL SELECT 'policies',format('%I.%I.%I',schemaname,tablename,policyname),
  jsonb_build_array(permissive,roles::text,cmd,qual,with_check)::text FROM pg_policies WHERE schemaname !~ '^pg_' AND schemaname<>'information_schema'
 UNION ALL SELECT 'triggers',format('%I.%I.%I',n.nspname,c.relname,t.tgname),
  jsonb_build_array(t.tgenabled,pg_get_triggerdef(t.oid),pn.nspname,p.proname,md5(pg_get_functiondef(p.oid)))::text
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
 WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND NOT t.tgisinternal
 UNION ALL SELECT 'constraints',format('%I.%I.%I',n.nspname,c.relname,k.conname),jsonb_build_array(k.contype,k.convalidated,pg_get_constraintdef(k.oid))::text
 FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'indexes',format('%I.%I',schemaname,indexname),jsonb_build_array(tablename,indexdef)::text FROM pg_indexes WHERE schemaname !~ '^pg_' AND schemaname<>'information_schema'
 UNION ALL SELECT 'roles',r.rolname,jsonb_build_array(r.rolsuper,r.rolinherit,r.rolcreaterole,r.rolcreatedb,r.rolcanlogin,r.rolreplication,r.rolbypassrls,r.rolconnlimit,r.rolvaliduntil,r.rolconfig)::text FROM pg_roles r
 UNION ALL SELECT 'memberships',format('%I.%I',p.rolname,m.rolname),jsonb_build_array(pg_get_userbyid(am.grantor),am.admin_option,am.inherit_option,am.set_option)::text
 FROM pg_auth_members am JOIN pg_roles p ON p.oid=am.roleid JOIN pg_roles m ON m.oid=am.member
 UNION ALL SELECT 'schemas',n.nspname,jsonb_build_array(pg_get_userbyid(n.nspowner),n.nspacl::text)::text FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'default_acls',format('%s.%s.%s',pg_get_userbyid(d.defaclrole),coalesce(n.nspname,'<global>'),d.defaclobjtype),jsonb_build_array(d.defaclacl::text)::text
 FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' OR d.defaclnamespace=0
 UNION ALL SELECT 'extensions',e.extname,jsonb_build_array(e.extversion,n.nspname,pg_get_userbyid(e.extowner))::text FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
 UNION ALL SELECT 'views',format('%I.%I',n.nspname,c.relname),jsonb_build_array(pg_get_viewdef(c.oid,true))::text
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('v','m')
 UNION ALL SELECT 'types',format('%I.%I',n.nspname,t.typname),jsonb_build_array(t.typtype,t.typcategory,
  t.typelem::regtype::text,t.typbasetype::regtype::text,t.typnotnull,t.typdefault,pg_get_userbyid(t.typowner),t.typacl::text,
  (SELECT jsonb_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid=t.oid))::text
 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'operators',format('%I.%s(%s,%s)',n.nspname,o.oprname,o.oprleft::regtype::text,o.oprright::regtype::text),
  jsonb_build_array(o.oprresult::regtype::text,o.oprcode::regprocedure::text,pg_get_userbyid(o.oprowner),o.oprcanmerge,o.oprcanhash)::text
 FROM pg_operator o JOIN pg_namespace n ON n.oid=o.oprnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'sequences',format('%I.%I',n.nspname,c.relname),jsonb_build_array(s.seqtypid::regtype::text,
  s.seqstart,s.seqincrement,s.seqmax,s.seqmin,s.seqcache,s.seqcycle)::text
 FROM pg_sequence s JOIN pg_class c ON c.oid=s.seqrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
 UNION ALL SELECT 'dependencies',pg_describe_object(d.classid,d.objid,d.objsubid)||' -> '||pg_describe_object(d.refclassid,d.refobjid,d.refobjsubid),
  jsonb_build_array(d.deptype)::text FROM pg_depend d JOIN pg_proc p ON d.classid='pg_proc'::regclass AND d.objid=p.oid
 JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
), categories(kind) AS (VALUES ('functions'),('relations'),('columns'),('policies'),('triggers'),('constraints'),('indexes'),
 ('roles'),('memberships'),('schemas'),('default_acls'),('extensions'),('dependencies'),('views'),('types'),('operators'),('sequences'))
SELECT categories.kind,encode(sha256(convert_to(coalesce(string_agg(
 jsonb_build_array(facts.object_key,facts.payload)::text,E'\n' ORDER BY facts.object_key,facts.payload),''),'UTF8')),'hex') AS digest
 FROM categories LEFT JOIN facts ON facts.kind=categories.kind GROUP BY categories.kind) h ORDER BY kind;
ROLLBACK;
