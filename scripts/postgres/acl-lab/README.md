# Reconciliação ACL — clone isolado de desenvolvimento

**Quarentena executada em laboratório isolado; o SQL de contexto ainda não foi testado.** Este pacote não é uma autorização
para conectar a API, publicar ou alterar produção. Repositório de referência:
`1373502d07f37526f3553fa2974f3a182b9ca083`.

## Arquivos e sequência

1. `origem-177.json`: metadados de 177 funções SECURITY DEFINER da origem
   (105 public, 69 private e 3 storage): assinatura, ACL, configuração e MD5
   da definição. A coleta usou search_path=pg_catalog. ACLs são evidência,
   não um plano automático de concessão.
2. `00-inventario-clone.sql`: consultas exclusivamente de catálogo, sem
   linhas de negócio. Conservar a saída em local privado.
3. `01-quarentena-177.sql`: compara o conjunto e as definições à origem,
   recusa ACL específica inesperada ou membro de extensão, revoga PUBLIC e
   transfere as 177 para `anjolav_acl_quarantine`: NOLOGIN, NOSUPERUSER,
   NOBYPASSRLS, sem membros. Nenhum EXECUTE é concedido à API. CREATE em
   public/private/storage é concedido ao owner apenas durante a transação.
4. `02-contexto-busca-dev.sql`: após 01, compara assinaturas e definições de
   15 funções e as sete políticas originais de clientes/funcionários/termos.
   Mantém 167 funções em quarentena e transfere as dez funções de contexto
   identificadas a `anjolav_context_owner`, também NOLOGIN, NOSUPERUSER,
   NOBYPASSRLS e sem membros. Concede SELECT de colunas específicas em sete
   tabelas auxiliares e cria sete policies de SELECT que vinculam linhas ao
   `auth.uid()`; não concede escrita a esse owner. Concede à API somente
   EXECUTE dos pontos necessários, USAGE de schemas e SELECT de colunas para
   perfil e busca. Os demais grants efetivos da API são verificados e podem
   causar aborto. Exige que a fundação `app_auth` já exista e esteja acessível.
5. `02-api-grants-candidatos.sql` é o rascunho anterior, bloqueado; use-o
   somente como referência histórica.

## Condições obrigatórias para eventual execução

- Usar PostgreSQL 17 em **cluster inteiro isolado**, não outro banco no cluster
  de produção: roles são globais ao cluster. Sem clientes nem integrações.
  Confirmar backup recuperável e uma estratégia de reversão antes de iniciar.
- Conferir o alvo e a saída do inventário. Os arquivos exigem banco nomeado
  `anjolav_acl_clone_<sufixo>` e o marcador de sessão
  `SET anjolav.acl_clone_guard = 'CLONE_ISOLADO_SEM_PRODUCAO';`.
  Essas travas não provam isolamento. O marcador deve existir na mesma sessão
  psql que executa cada arquivo. Nunca renomear produção para passar a trava.
- Executar 01 e 02 apenas após revisão humana, nessa ordem. Cada um é uma
  transação distinta: se 02 falhar, 01 continuará aplicado e o banco continuará
  em quarentena. Para reverter depois de COMMIT, restaurar o backup ou preparar
  reversão por assinatura/owner/ACL com base no inventário prévio.
- A troca de ownership de objetos pertencentes a superusuário exige autoridade
  do owner/operador administrativo existente. Os arquivos não concedem
  superusuário a nenhum papel, mas exigem CREATE ROLE, GRANT, CREATE POLICY e
  autoridade de transferência. Em PostgreSQL 17 um criador não superusuário pode
  ganhar membership automático do papel criado; o pós-requisito aborta se isso
  acontecer.
- Divergência de hash, função, ACL, policy, ROLE, CREATE de schema ou privilégio
  fora do escopo bloqueia a transação. `pg_get_functiondef` e `pg_get_expr`
  podem variar por versão/formatação ou resolução de tipos; investigar uma
  divergência, sem retirar a trava automaticamente. MD5 é fingerprint de
  comparação e não prova resistência a adulteração deliberada.

## Escopo e riscos

- A solução habilita *somente o caminho proposto* de login/contexto e pesquisa
  de clientes; o login, MFA, ativação e sessão continuam dependendo da fundação
  `app_auth` e de infraestrutura/credenciais seguras já configuradas. Os
  grants amplos anteriores de `app_auth` não foram ampliados nem reduzidos.
- As policies novas vinculam membership, área, funcionário e administrador ao
  actor. Tabelas tenant e configurações são filtradas via membership; permissões
  de módulo, via funcionário do actor. Esse tratamento precisa de validação com
  empresas e contas fictícias: diferenças de semântica em relação ao owner da
  origem que ignorava RLS são possíveis.
- O papel de conexão do pool deve ser confiável, sem privilégios próprios
  amplos e sem possibilidade de personificar os owners; claims são parâmetros
  controlados pelo backend. `readOnly` na API não significa transação READ ONLY.
- As 167 funções em quarentena podem ser disparadas por triggers mesmo sem grant
  de EXECUTE ao usuário. Não executar operações de escrita nem conectar serviços
  antes de revisar essas dependências. O SQL não garante que triggers não
  tenham privilégios recebidos de PUBLIC; o clone precisa permanecer isolado.
- O script não prova segurança de todas as funções INVOKER, extensões, views,
  privilégios padrão, código da API ou integrações. A leitura da origem não
  equivale à inspeção atual do clone nem prova completude do inventário de
  dependências dinâmicas.
- Testes posteriores são necessários antes da liberação, com dados fictícios e
  dentro do limite global decidido pelo usuário. Nenhum teste funcional foi
  executado na preparação. Os arquivos também não foram aplicados ao clone.


## Ensaio na VPS em 30/11/2026

Em um container PostgreSQL sem rede, a cópia recebeu a quarentena das 177 funções
com verificação das definições e, depois, as políticas de contexto e busca. Um
ensaio em transação revertida com empresas, cliente e operador fictícios retornou
um cliente autorizado e nenhum resultado para outra empresa ou área. A primeira
tentativa do ensaio falhou porque um identificador fictício já existia; a segunda
usou identificadores distintos e passou. Isso não verifica a API HTTP, arquivos,
as 167 funções restantes nem os fluxos do ERP. Nenhuma mudança foi aplicada ao
banco de produção ou à cópia integrada ligada à API.
