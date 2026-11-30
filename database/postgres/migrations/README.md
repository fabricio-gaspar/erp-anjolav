# Migrations do PostgreSQL bruto

Este diretório é a fonte de verdade para as alterações futuras no PostgreSQL 17 hospedado na VPS. Ele não substitui nem reaplica em massa o histórico `supabase/migrations`: a cópia inicial do banco foi feita a partir de um backup validado, e as mudanças novas devem ser acrescentadas aqui de forma incremental.

## Formato obrigatório

Cada arquivo SQL deve usar o nome `AAAAMMDDHHMMSS_descricao-curta.sql`, por exemplo:

```sql
-- AnjoLav PostgreSQL migration
-- Adiciona índice para consulta de ROLs por cliente.
CREATE INDEX CONCURRENTLY IF NOT EXISTS ...;
```

- Não reescreva migrations já homologadas.
- Não inclua credenciais, dados reais, `COPY` de clientes ou seeds de produção.
- Operações destrutivas exigem a linha `-- anjolav: destructive-reviewed`, análise de impacto, backup recuperável e plano de reversão.
- Operações que não podem ser transacionais, como `CREATE INDEX CONCURRENTLY`, exigem a linha `-- anjolav: nontransactional-reviewed` e plano de rollback na PR.
- Uma migration é aplicada primeiro em `anjolav_dev`; somente a mesma revisão aprovada segue para `anjolav_main`.

O comando `npm run check:postgres-migrations` valida esse contrato na CI. O
runner `npm run db:migrate` registra versão, checksum SHA-256, ambiente, operador
e SHA de release em `public.anjolav_schema_migrations`, bloqueia concorrência com
lock consultivo e falha se alguém alterar uma migration já aplicada. MAIN exige
`--allow-main` e `ANJOLAV_PROMOTION_RELEASE_SHA` com o SHA completo aprovado.
