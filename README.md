# AnjoLav ERP

ERP web para lavanderias com operação Doméstica e Industrial, painel
administrativo, PDV, produção, delivery, caixa, faturamento e integrações.

## Acesso

- [Painel Administrativo](https://anjolav-erp.fabriciogasparr.chatgpt.site/admin/visao-geral)
- [PDV Doméstico](https://anjolav-erp.fabriciogasparr.chatgpt.site/pdv/domestico)
- [PDV Industrial](https://anjolav-erp.fabriciogasparr.chatgpt.site/pdv/industrial)

Os painéis exigem autenticação, vínculo ativo com a empresa e permissões de
área e módulo. O projeto usa Supabase Auth, Postgres com RLS e Edge Functions.

## Desenvolvimento

Requer Node.js 24 ou superior. Copie `.env.example` para `.env.local` e
configure somente as chaves públicas do frontend. Segredos de provedores
pertencem ao ambiente das Edge Functions.

```bash
npm ci
npm run dev
```

## Verificação

```bash
npm run preflight:production
npx playwright install chromium
npm run test:e2e
```

O pré-voo executa verificações locais de contratos, MFA, Edge Functions,
TypeScript, testes, lint, desempenho estático e build. O teste E2E completo
exige ambiente de homologação e contas fictícias nas variáveis descritas em
`e2e/homologation-journey.spec.ts`. A aprovação comercial exige ainda
ensaios de dois tenants e perfis restritos, restauração de backup, impressão
física e integrações externas habilitadas.

## Ambientes

- [Fluxo PostgreSQL MAIN e DEV](docs/POSTGRES_MAIN_DEV.md)
- [Ambientes de código e publicação](docs/AMBIENTES-MAIN-DEV.md)

## Publicação

O frontend é publicado no projeto Sites identificado em
`.openai/hosting.json`. Migrações e Edge Functions são aplicadas no projeto
Supabase correspondente e validadas antes do frontend. Nunca execute
migrações somente porque o build passou. O boleto e a NFS-e dependem de
configuração e homologação do provedor antes de habilitar.

### Conferência dos pagamentos antes da publicação

O build consulta automaticamente o banco quando o ambiente fornece
`SUPABASE_ACCESS_TOKEN` com permissão de leitura do projeto. Para usar o conector
Supabase em seu lugar, siga o procedimento abaixo.

No projeto Supabase de produção `uomhckyqghkcnctbdwvp`, execute
`scripts/read-payment-schema.sql` com acesso de leitura. Salve o objeto JSON
da coluna `evidence` em um arquivo temporário fora do repositório. Informe
seu caminho em `ANJOLAV_PDV_SCHEMA_FILE` no ambiente que executa
`npm run build`. O build de publicação compara a consulta recente ao
banco, os tipos de `pdv_pagamentos` e as projeções do painel e das Edge Functions.
A conferência contém somente nomes de colunas. Para trabalhar localmente,
`npm run preflight:production` executa as verificações e o build local.
