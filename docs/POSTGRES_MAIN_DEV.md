# PostgreSQL 17: MAIN e DEV

## Estado da infraestrutura

A VPS possui dois PostgreSQL 17 separados em containers Docker, sem expor a porta do banco à Internet:

- `anjolav_main`: cópia operacional de produção, com dados reais.
- `anjolav_dev`: mesma estrutura, regras e vínculos, mas sem dados operacionais.

Os containers usam volumes e redes independentes e recebem limites de recursos próprios. Os backups lógicos locais são automáticos e retidos por 14 dias; o Hostinger mantém cópias automáticas semanais fora da VPS. Um backup posterior à migração foi restaurado em um banco temporário e validado antes de este procedimento ser considerado concluído. A infraestrutura, os timers e o verificador de restauração estão versionados em [`infrastructure/postgres`](../infrastructure/postgres).

## Limite importante da transição

O frontend publicado ainda usa Supabase para autenticação, RLS, Edge Functions, Storage e recursos em tempo real. PostgreSQL puro não oferece essas superfícies por si só, e o navegador nunca deve conectar diretamente ao banco.

Por isso, os bancos PostgreSQL estão prontos e isolados, mas **o site oficial não deve ser redirecionado a eles** até existir uma API de aplicação, autenticação, armazenamento de arquivos e camada de autorização compatíveis. A migração de dados não é, sozinha, uma migração de aplicação.

## Fluxo de entrega

1. Desenvolva em `feature/*` ou `fix/*` e integre em `dev`.
2. Acrescente mudanças de banco somente em `database/postgres/migrations/`.
3. A CI valida código, o contrato das migrations e aplica todas elas em um PostgreSQL 17 descartável.
4. Aplique a migration em `anjolav_dev` com `npm run db:migrate` e homologue com dados fictícios.
5. Execute `npm run check:postgres-cutover`. Ele precisa concluir sem apontar SDK, configuração de navegador ou Edge Function do Supabase.
6. No GitHub, execute **Promote dev to main** sobre o SHA exato homologado, digitando `PROMOVER_MAIN`.
7. O workflow repete esse bloqueio, cria uma branch de release imutável e abre uma pull request para `main`; ele nunca força alterações diretas na produção.
8. Antes de mesclar, confirme backup recuperável de `anjolav_main`, revise a migration e aprove a PR.
9. Após a mesclagem, aplique a mesma migration aprovada em MAIN e faça smoke tests. Dados de DEV nunca seguem para MAIN.

## Configuração necessária no GitHub

Antes da primeira promoção, configure no repositório:

- proteção de `main`: pull request obrigatória, CI obrigatório, sem force push nem exclusão;
- Environment `release-approval`: revisores obrigatórios para autorizar a abertura da PR de release;
- Environment `production`: revisores obrigatórios para o futuro workflow pós-merge, que fará deploy e migrations de MAIN;
- permissão de workflows como **Read and write** para que ele crie a branch de release e a pull request;
- quando houver um deploy real na VPS, segredos exclusivos por ambiente. Nunca reutilize a senha do banco MAIN nem coloque chaves no repositório.

O workflow promove apenas código versionado e cria a PR segura. Deploy da aplicação e aplicação de SQL em MAIN continuam etapas explícitas até a API substituta do Supabase estar homologada. O runner registra cada migration com checksum e falha se o banco não estiver alinhado com o repositório.
