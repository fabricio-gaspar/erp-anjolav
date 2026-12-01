# Substituição administrativa em laboratório descartável

Preparado localmente. **Nenhum cluster foi iniciado, SQL aplicado ou teste executado nesta rodada.** Esta alternativa usa `postgres` apenas em um cluster local novo e descartável. O `CREATE OR REPLACE FUNCTION` mantém OID, owner, ACL e configuração; o pós-check exige igualdade exata e o hash novo. O script não concede `CREATE` nem `EXECUTE` ao owner e a função permanece em quarentena. A propriedade de preservação de owner e ACL do `CREATE OR REPLACE` é documentada pelo PostgreSQL; ainda assim, o SQL a verifica antes do COMMIT.

Arquivos:

- `run-local.sh`: prepara um cluster novo em `/private/tmp`, sem endereço TCP e com socket em diretório 0700, usando somente binários PostgreSQL 17 indicados pelo operador. As conexões recebem explicitamente o caminho do socket criado; não aceita URL ou host. O cluster é parado e apagado na saída. Se o encerramento falhar, preserva o diretório e informa o caminho; uma interrupção forçada pode exigir limpeza manual.
- `00-inventario.sql`: em transação READ ONLY, lista metadados, definições de funções e 17 hashes de fotografia. Não lê registros das tabelas de negócio. Proteger a saída: definições podem conter informação sensível de configuração, mesmo sem dados de negócio.
- `01-manifesto-auditoria.txt`: inicialmente vazio. Após auditoria humana, recebe somente linhas `categoria hash` do inventário; é analisado como **dados**, sem executar SQL nem comandos psql fornecidos pelo manifesto.
- `02-aplicar-como-postgres.sql`: comparação integral da fotografia revisada, validações e substituição transacional do corpo legado. Confere hash original, OID/owner/ACL/proconfig, owner NOLOGIN sem superusuário/BYPASSRLS e sem membresias, ausência de EXECUTE para terceiros, ausência de CREATE para o owner, RLS de tabelas essenciais, funções diretas, triggers ativos e índice único da chave.
- `03-reverter-como-postgres.sql`: transação simétrica para restaurar a definição original, exigindo fotografia revisada do **estado corrigido**, função ainda sem EXECUTE externo e marcador específico. A definição restaurada tem o defeito: mantê-la em quarentena. Não apaga nem altera metadata ou pagamentos.

## Preparação futura do laboratório

1. Usar somente em estação local confiável, não na VPS. Fornecer executáveis PostgreSQL 17 confiáveis, um arquivo custom `pg_dump` **sintético e apenas de esquema**, e um manifesto de roles sintético revisado. Ambos os arquivos devem ser de origem confiável e seus SHA-256 conferidos independentemente. O script recusa entradas de dados, extensões, linguagens procedurais, conectividade externa e event triggers listados no arquivo; antes de iniciar o servidor, também recusa concessões de CREATE em qualquer schema e ownership de schema para os owners restritos encontrados no SQL extraído, e recusa membresias desses owners no manifesto de roles; se o esquema exigir algum deles, aborta, não os remove para contornar o bloqueio. `pg_restore --schema-only` não torna seguro um arquivo malicioso: restauração de DDL como superusuário ainda exige revisão humana.
2. O arquivo de roles contém apenas linhas no formato fixo abaixo, sem SQL nem comandos psql. `postgres` e `pg_*` são recusados; roles geradas nunca recebem superusuário, BYPASSRLS, CREATEROLE, CREATEDB, REPLICATION ou ADMIN OPTION. As linhas abaixo são **exemplo incompleto**; o arquivo real precisa refletir os papéis e membresias revisados do dump sem reintroduzir privilégios amplos.

   ```text
   ROLE authenticated NOLOGIN INHERIT
   ROLE anjolav_api NOLOGIN INHERIT
   ROLE anjolav_api_login LOGIN NOINHERIT
   ROLE anjolav_acl_quarantine NOLOGIN NOINHERIT
   ROLE anjolav_context_owner NOLOGIN NOINHERIT
   MEMBER authenticated anjolav_api INHERIT SET
   MEMBER anjolav_api anjolav_api_login NOINHERIT SET
   ```

3. Executar `run-local.sh inventory PG17_BIN ROLES_LIST ROLES_SHA256 SCHEMA_CUSTOM SCHEMA_SHA256 OUTPUT_DIR`, substituindo argumentos por caminhos/valores locais revisados. `OUTPUT_DIR` deve estar em `/private/tmp`. O resultado detalha todas as funções e metadados dos schemas não sistêmicos e fornece 17 linhas candidatas. Revisar semanticamente os corpos e as funções chamadas, triggers, RLS, ACLs, proprietários, memberships, views, tipos, operadores, índices, constraints, sequences e SQL dinâmico; inspecionar também objetos relacionados que não sejam capturados por `pg_depend`.
4. Somente depois da revisão, preencher manualmente `01-manifesto-auditoria.txt` com as 17 linhas `categoria hash`. Copiar hashes sem examinar os objetos **não é auditoria**. A execução em modo `apply` cria outro cluster efêmero a partir dos mesmos arquivos e compara toda a fotografia; qualquer deriva aborta. O SHA de cada arquivo é comparado pelo roteiro, mas não comprova que seu conteúdo seja confiável ou seguro.
5. `run-local.sh apply ...` aplicaria a transação somente nesse cluster descartável, que será encerrado e removido ao final. `rollback ...` exige outro arquivo de esquema sintético que já contenha a função corrigida e um manifesto auditado desse estado; restaura apenas a definição antiga, que continua sem EXECUTE externo. O roteiro não persiste a alteração em outro banco nem executa testes de negócio.

Os guards SQL também exigem `session_user=current_user=postgres`, PostgreSQL 17, banco com nonce `anjolav_replay_lab_<16 hex>`, conexão Unix, uma única sessão cliente e o `system_identifier` fornecido pelo roteiro a partir do cluster recém-criado. Esses marcadores não são uma prova criptográfica de ambiente: se os SQLs forem executados diretamente em outro lugar, um superusuário pode forjá-los. Para cumprir o escopo, não os execute diretamente nem na VPS; use somente o roteiro local e revise os binários e artefatos de entrada.

## Segurança e limites

- `initdb` usa `trust` para conexão Unix **apenas no diretório temporário 0700** e rejeita TCP; outros processos do mesmo usuário local ainda são uma fronteira de confiança. `listen_addresses=''` impede conexões TCP de entrada, mas não é um firewall de saída nem sandbox contra SQL/DDL malicioso do arquivo. Use apenas artefatos sintéticos verificados e estação confiável.
- O manifesto usa SHA-256 sobre os metadados agregados; os corpos de funções entram também identificados por MD5, que serve apenas para detectar deriva e não é prova criptográfica contra alterações maliciosas. Ele captura deriva de funções, relações, colunas, policies, triggers, constraints, índices, roles, memberships, schemas, default ACLs, extensões, dependências catalogadas, views, tipos, operadores e sequences em todos os schemas não sistêmicos. Ele não garante que a revisão semântica seja correta; SQL dinâmico, efeitos indiretos, chamadas de extensões e comportamentos fora do catálogo continuam exigindo análise. Não inventariar, remover ou desabilitar triggers para fazer o guard passar.
- Os checks abrangem as tabelas e funções diretas conhecidas. Dependências ainda em quarentena, RLS ou grants insuficientes podem impedir o uso posterior da função corrigida. O SQL não retira a função da quarentena e não deixa a API pronta.
- Sem os arquivos sintéticos, suas hashes, 17 linhas de auditoria e roles corretas, `apply` e `rollback` abortam. O owner pode permanecer `anjolav_acl_quarantine` ou ser `anjolav_pdv_owner`, mas precisa ter ACL apenas para si e nenhuma membership, propriedade de tabela ou CREATE em schemas não sistêmicos.
- A implementação e o rollback SQL não foram analisados por um servidor nesta rodada. Há limitações de replay legado e do lote externo descritas no README pai; o orçamento de testes continua inalterado.
