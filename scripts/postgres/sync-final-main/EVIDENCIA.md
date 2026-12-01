# Evidência do ensaio de sincronização de MAIN

Em 01/12/2026, a implantação de produção do ERP registrada pelo Sites estava na versão 342, commit `586c9fc240fd162cbdd153ffa1f3fcd3cc6852c9`, com publicação concluída. A versão 295 era a referência histórica. O procedimento foi desenvolvido em checkout separado a partir de `ba12183a6d08dfc306a0556b14d578aecf00877f`. [Site oficial](https://anjolav-erp.fabriciogasparr.chatgpt.site).

## Ensaio reproduzível

`node scripts/postgres/sync-final-main/ensaio.mjs` concluiu com código 0. Foi executado em um contêiner Docker sem rede, com PostgreSQL 17.12 e o checkout montado em leitura. Os três clusters usaram sockets Unix e o Storage simulado respondeu no loopback. Os dados e os arquivos eram fictícios.

```text
17.12 (Debian 17.12-1.pgdg12+1)
OK captura e restauração, 7 tabelas, 1 sequência, 3 buckets, 3 arquivos, 6 GET
OK recusa sem pausa, colisões e tentativa de usar o banco anterior como destino
OK recusa alteração nos bytes com tamanho e ETag iguais
OK recusa mudança na mesma contagem de Auth, JSON e sequência
OK recusa omissão de schema incompatível com dados
OK banco anterior preservado e backup restaurado em outro banco
```

A execução válida conferiu os SHA-256 do dump de origem, do backup anterior e dos arquivos gravados. O ensaio verificou a ausência de `verified.json` nas execuções com divergência. O banco anterior continuou acessível com o registro testemunha, que também foi recuperado a partir do backup em um banco vazio separado.

O ESLint dos três scripts, `git diff --check`, o contrato das migrations, os quatro testes de exportação de dados e o teste do conversor de inventário passaram.

## Situação para a virada

O modo oficial e as credenciais reais ficaram fora do ensaio. MAIN, seus bancos e arquivos e o staging remoto permaneceram intocados. As alterações estão restritas a `scripts/postgres`. O gate `npm run check:postgres-cutover` continua bloqueando a promoção nesta base por dependências do frontend e das Edge Functions em relação ao Supabase.
