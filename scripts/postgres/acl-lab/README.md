# AnjoLav — proposta de quarentena e reconciliação ACL

**Situação:** proposta não executada nem testada; não é migration de produção nem
libera a API. Inventário da origem coletado em leitura nesta sessão. Repo:
`1373502d07f37526f3553fa2974f3a182b9ca083`.

## Arquivos

- `origem-177.json`: assinaturas, owners, ACL explícita/por padrão, configuração
  e MD5 da definição com search_path=pg_catalog, somente metadados da origem. Os grants são evidência,
  não instruções para reproduzir.
- `02-api-grants-candidatos.sql`: comandos individuais comentados, bloqueados
  por exceção até revisão; não são suficientes para liberar a API.
- `00-inventario-clone.sql`: leitura de catálogo do clone; saída pode conter
  nomes internos e deve ser armazenada de forma privada.
- `01-quarentena-177.sql`: transação psql que falha se não houver correspondência
  exata com as 177 funções e respectivas definições ou se existir qualquer ACL
  específica de não proprietário. Fecha PUBLIC e transfere para owner NOLOGIN,
  NOSUPERUSER e NOBYPASSRLS, sem conceder EXECUTE à API. No fim, o CREATE no
  schema é revogado. Nenhum grant de tabela ou de execução é criado.

## Antes de qualquer execução futura

1. Usar **instância/cluster PostgreSQL isolado**, não apenas outro banco no
   cluster de produção: papéis são globais ao cluster. Nenhum cliente ou
   integração deve estar conectado; a quarentena interrompe chamadas e triggers.
   O nome do banco e marcador são travas contra erro, não provam isolamento.
2. Verificar backup recuperável e comparar inventário do clone. O SQL exige
   `anjolav_acl_clone_<sufixo>` e marcador explícito, além de papel inexistente.
   Não renomear banco de produção para satisfazer o guard.
3. Conferir a revisão por assinatura, hashes, privilégios residuais, políticas,
   default ACL, schemas, extensões e diferenças de versão/search_path. Hash de
   `pg_get_functiondef` pode divergir por formatação/resolução de tipos mesmo
   com funções semanticamente equivalentes: falha é intencional; investigar.
4. Planejar a autoridade de execução. Transferir objetos de owner superusuário
   pode exigir o próprio owner/operador administrativo existente. O script não
   concede superusuário a nenhum papel; não resolve sozinho a autorização de
   executar DDL. CREATE temporário no schema e CREATE ROLE exigem autoridade.
   No PostgreSQL 17, CREATE ROLE por operador não superusuário pode gerar
   membership automático; o pós-requisito detecta qualquer membership e aborta.
5. Revisar janela, impacto e reversão antes de execução. A transação aborta se
   houver erro; após COMMIT, reverter requer restauração ou script de reversão
   derivado do catálogo anterior por assinatura, owner e ACL. Não reaplicar ACL
   da origem cegamente.

## Liberação mínima para a API — ainda bloqueada

- Primeiro reconciliar `auth.uid()`, `auth.jwt()`, membership `authenticated`,
  claims e os contextos de empresa/MFA, seus owners e suas dependências.
- Depois preparar grants por função e por tabela para a busca invoker
  `public.buscar_clientes_pdv(uuid,text,text)`, suas funções privadas,
  `public.clientes`, `private.pdv_cliente_termos` e `public.funcionarios`,
  preservando RLS para `anjolav_api`; confirmar a política efetiva do clone.
- O owner da origem de 174 funções tem BYPASSRLS. Sem BYPASSRLS, funções de
  contexto podem falhar ou sofrer recursão em políticas. Os grants e eventuais
  políticas para cada owner dedicado exigem inventário e revisão transitiva.
  Não mover as funções de quarentena para um owner compartilhado e liberá-las
  apenas para fazer a API funcionar.
- Revisar por operação os grants amplos já declarados para `app_auth`, inclusive
  requisitos dos bloqueios FOR SHARE/FOR UPDATE. A API usa SET LOCAL ROLE e
  claims locais; readOnly no código é um modo de bloqueio, não BEGIN READ ONLY.
- Storage, funções de trigger, rotas e mutações de domínio permanecem bloqueados.
  Triggers podem disparar mesmo sem EXECUTE do usuário; a quarentena não é uma
  barreira para escrita e não autoriza conectar clientes. PUBLIC também pode
  ter outros privilégios no banco: ausência de EXECUTE não prova isolamento.
- Não existe ainda mapa aprovado das 177 dependências, owners definitivos,
  papéis chamadores e ACL alvo; os sete PUBLIC EXECUTE na origem não foram
  reproduzidos. Scripts não instalam RLS nem validam autorização ou segurança.
- O preflight recusa ACLs específicas existentes, em vez de removê-las
  automaticamente. Examine quem as concedeu, heranças e grant options. Não
  use REVOKE CASCADE sem análise de impacto.
- Validação posterior exige dados fictícios, casos de permissão e negação,
  isolamento por empresa, MFA, triggers e restauração. Limite global de
  testes somente dentro do limite definido pelo usuário. Nenhum teste foi executado nesta preparação.

