-- Catálogo público sem linhas de negócio. Executar no projeto de produção.
with relations as (
  select table_name, jsonb_agg(column_name order by column_name) as columns
  from information_schema.columns where table_schema='public' group by table_name
), routines as (
  select p.proname, array(
    select arg.name from unnest(p.proargnames) with ordinality as arg(name, i)
    where p.proargmodes is null or p.proargmodes[arg.i] in ('i','b','v')
    order by arg.name
  ) as args
  from pg_proc p where p.pronamespace='public'::regnamespace
    and p.prokind='f' and p.prorettype not in ('trigger'::regtype,'event_trigger'::regtype)
), signatures as (
  select proname,jsonb_agg(args) as variants from routines group by proname
)
select jsonb_build_object(
  'project','uomhckyqghkcnctbdwvp','verifiedAt',now(),'table','public.pdv_pagamentos',
  'columns',(select columns from relations where table_name='pdv_pagamentos'),
  'relations',(select jsonb_object_agg(table_name,columns) from relations),
  'routines',(select jsonb_object_agg(proname,variants) from signatures)
) as evidence;
