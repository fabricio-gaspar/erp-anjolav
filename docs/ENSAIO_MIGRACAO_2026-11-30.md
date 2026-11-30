# Ensaio da migração para PostgreSQL próprio — 30/11/2026

Este documento registra um ensaio, não uma autorização de publicação. O site
oficial ainda depende do Supabase; DEV não está homologado e MAIN não foi
alterado neste ensaio.

## Evidências

- Um dump em formato customizado foi restaurado com sucesso em uma base de
  ensaio isolada no container PostgreSQL 17 de DEV. O dump não inclui
  proprietários, concessões de acesso ou papéis globais.
- Foram excluídos da lista de restauração os componentes indisponíveis
  `pg_graphql` e `supabase_vault` e seus objetos associados. A tabela de
  segredos de Vault da origem estava vazia na conferência. Isso não demonstra,
  por si só, compatibilidade de todas as funções e integrações.
- A restauração apresentou 103 tabelas públicas, 234 políticas, 3.169 clientes,
  381 produtos, 2.381 endereços e 24 usuários de autenticação no retrato
  capturado. Contagens não comprovam equivalência de permissões ou fluxos.
- Os 15 objetos de Storage inventariados foram copiados para diretórios
  privados na VPS. Cada arquivo foi relido e comparado por SHA-256 com uma
  segunda leitura da origem. A comparação posterior do inventário de objetos
  também coincidiu. Os diretórios ainda não são o armazenamento da aplicação.
- A migration de autenticação própria foi ensaiada em transação revertida sobre
  a restauração: identificou 24 contas e exigiria ativação para as 24. Os
  usuários ainda precisam de um fluxo seguro de ativação e entrega de links.
- Um ensaio com o papel da API não conseguiu ler `public.clientes`. O dump foi
  feito sem grants e a migration de autenticação ainda não concede os acessos
  de domínio. Concessões devem ser definidas por operação, junto com testes de
  RLS e isolamento por empresa; não conceder acesso amplo como atalho.
- A ausência de ACLs também fez com que as 105 funções `SECURITY DEFINER` do
  schema público ficassem executáveis por `PUBLIC` na base restaurada; na origem
  a mesma consulta retornou zero. Na base de ensaio foi revogado `EXECUTE` de
  `PUBLIC` nessas funções e o resultado zero foi confirmado. A medida apenas
  fecha esse acesso padrão: os grants específicos por papel ainda precisam
  ser reconstruídos e testados, inclusive para as funções de autenticação.
- Na origem, as 105 funções `SECURITY DEFINER` são de papéis que ignoram RLS,
  mas não são superusuários. Na restauração sem ownership, as 105 pertencem a
  um superusuário. Essa diferença precisa ser resolvida por função e papel,
  com testes de privilégios, antes de permitir chamadas da aplicação.
  A verificação somente de leitura `scripts/postgres/audit-restored-security.mjs`
  examina também funções dos schemas `private`, `auth` e `storage`, sem expor
  a URL do banco na saída. Ela exige ausência de execução por `PUBLIC` nesses
  schemas, critério mais restritivo que a origem: havia sete funções privadas
  executáveis por `PUBLIC`, que exigem revisão antes de uma eventual exceção.
  É uma verificação parcial: aprovação não substitui a comparação de grants,
  RLS, funções e testes de isolamento.
- A comparação dos demais schemas encontrou, na base de ensaio, 69 funções
  privadas e três de Storage executáveis por `PUBLIC`; na origem os valores eram
  sete e zero. O acesso `PUBLIC` foi revogado provisoriamente para as 72 na
  base de ensaio. Todas as 177 funções privilegiadas nos três schemas ainda
  pertencem a superusuário e os grants necessários ao ERP não foram refeitos.
- Em 30/11/2026, os timers de backup PostgreSQL e de ensaio de restauração
  estavam ativos; as últimas execuções registradas dos serviços retornaram
  sucesso. Isso não comprova backup dos arquivos copiados do Storage nem a
  restauração conjunta de banco e arquivos da nova plataforma.
- Uma cópia local de ensaio foi criada na VPS contendo o dump, a lista de
  restauração compatível com PostgreSQL 17 e os 15 arquivos. Os hashes dos
  arquivos extraídos conferiram e o dump extraído foi restaurado em um banco
  temporário separado; nele, as contagens de clientes, produtos, usuários e
  metadados de arquivos coincidiram (3.169, 381, 24 e 15). O ensaio usa
  restauração sem ownership e ACL, sujeito às limitações acima. A cópia é
  local, não criptografada, protegida por permissões do sistema, e não protege
  contra perda da VPS nem representa backup automatizado da plataforma nova.

## Antes da homologação de DEV

1. Reconciliar grants, papéis, ownership e execução das funções com privilégios
   mínimos; testar políticas com usuários de empresas diferentes.
2. Concluir autenticação, ativação e recuperação de senha; testar rotação de
   sessões, concorrência entre abas e revogação de tokens já emitidos.
3. Implementar endpoints dos domínios e a integração dos anexos copiados,
   preservando autorização, privacidade e acesso por empresa. A biblioteca
   local de objetos não é, sozinha, uma API de arquivos.
4. Substituir chamadas e configurações de frontend e as Edge Functions;
   validar todos os contratos e o funcionamento offline.
5. Validar backup e restauração da nova plataforma, usar dados fictícios nos
   testes operacionais e reconferir origem e destino antes de qualquer corte.

O conjunto de dados pode mudar enquanto a origem estiver ativa. A migração
definitiva exige nova sincronização coordenada e verificação de integridade;
o ensaio registrado aqui não é um ponto de corte em produção.
