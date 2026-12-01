# PostgreSQL 17 AnjoLav

Esta pasta torna reproduzível a infraestrutura PostgreSQL da VPS. Ela não traz
dados, senhas, dumps, chaves SSH nem arquivos `.env` reais.

## Ambientes isolados

O mesmo `compose.yaml` sobe um ambiente por vez. A produção existente usa:

- `ANJOLAV_ENV=main`: banco `anjolav_main`, container `anjolav-main-db`, rede e volume próprios;
- `ANJOLAV_ENV=dev`: banco `anjolav_dev`, container `anjolav-dev-db`, rede e volume próprios.

Cada container fica apenas na sua rede Docker interna, sem `ports:` publicados.
O usuário dono do schema fica apenas no container; a futura API recebe um usuário
de aplicação com menos privilégios. Senhas são Docker secrets em arquivos `0600`
fora do Git.

## Instalação segura

1. Crie `/srv/anjolav/{main,dev}/secrets` com modo `0700` e arquivos de senha
   próprios de cada ambiente, modo `0600`.
2. Copie `.env.example` para `/srv/anjolav/<ambiente>/postgres.env`, ajuste só
   os caminhos e limites daquele ambiente.
3. A partir desta pasta, execute para cada ambiente:

   ```bash
   docker compose --env-file /srv/anjolav/main/postgres.env -f compose.yaml up -d
   docker compose --env-file /srv/anjolav/dev/postgres.env -f compose.yaml up -d
   ```

4. Instale os dois scripts em `/usr/local/sbin`, com `root:root` e modo `0750`.
   Copie as unidades `systemd/`, execute `systemctl daemon-reload` e habilite os
   timers de backup e verificação de restauração.

Nunca use este procedimento para sobrescrever o container de produção existente
sem backup recuperável e uma janela de manutenção aprovada.

## Backup e recuperação

- `backup-anjolav-postgres` cria dumps customizados, valida com `pg_restore --list`,
  produz SHA-256 e retém 14 dias.
- `verify-anjolav-postgres-backup` valida checksum e restaura o dump mais recente
  em um banco temporário, verifica tabelas, FKs e tabelas críticas, depois remove
  somente o banco temporário.
- O Hostinger mantém backups automáticos semanais fora da VPS. Isso complementa,
  mas não substitui, o backup lógico diário e o ensaio de restauração.

Para comparar o conteúdo após a restauração final, configure as URLs privadas
`ANJOLAV_SOURCE_DATABASE_URL` e `ANJOLAV_DESTINATION_DATABASE_URL` e execute
`node scripts/postgres/compare-data-snapshots.mjs` com as gravações suspensas.
O relatório identifica tabelas divergentes por colunas ou conteúdo sem imprimir
registros. Ele cobre tabelas `public`, `private` e metadados de armazenamento.
Valide contas, sessões, permissões e arquivos separadamente.

## Migrations de aplicação

Execute migrations apenas de um ambiente confiável, com uma URL de banco que não
vai para o navegador:

```bash
ANJOLAV_DATABASE_ENV=dev DATABASE_URL='postgresql://...' npm run db:migrate
ANJOLAV_DATABASE_ENV=dev DATABASE_URL='postgresql://...' npm run db:migrate -- --check
```

Para `main`, o runner exige `--allow-main` e `ANJOLAV_PROMOTION_RELEASE_SHA` com
o SHA completo aprovado. Ele grava checksum e operador em
`public.anjolav_schema_migrations`, usa lock consultivo e falha se alguém editar
uma migration já aplicada.
