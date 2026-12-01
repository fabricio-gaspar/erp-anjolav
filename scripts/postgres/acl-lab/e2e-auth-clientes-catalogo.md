# Ensaio agregado da API no clone isolado

Este ensaio ainda não foi executado. Ele usa PostgreSQL 17 e o HTTP real da
API, com credenciais e registros fictícios. É um único teste `node:test`, fora
da descoberta automática; não usa o bootstrap `index.mjs` nem o navegador.

## Antes de executar

- Prepare um **cluster PostgreSQL inteiro, local, descartável e sem dados reais**,
  desconectado de serviços e de produção. A string de confirmação e o socket
  Unix não provam isolamento: inclusive um socket pode ser encaminhado.
- O template sanitizado `anjolav_acl_clone_<sufixo>` precisa ter a fundação
  `app_auth`, o esquema de origem, as políticas RLS originais e os passos 01 e
  02 deste diretório previamente revisados e aplicados. As verificações de
  versão, RLS e fingerprints falham fechadas se o clone for incompatível. Não
  aplique esses passos em produção nem apenas para fazer o teste passar.
- Informe um administrador superusuário exclusivo desse cluster e um login
  distinto da API, sem privilégios elevados, membro de `anjolav_api`. A API
  precisa dos privilégios de autenticação e de leitura documentados em 02.
  O template deve estar sem outras conexões. O diretório do socket deve ser
  caminho absoluto real, sem links simbólicos.
- Quando o catálogo é solicitado, o teste concede a `anjolav_api` SELECT em colunas específicas de
  `public.produtos` **somente na cópia descartável**. Não cria nem relaxa
  políticas RLS; a política real precisa autorizar os resultados corretos.
  Uma falha de política ou privilégio é um bloqueio para investigar, não uma
  instrução para conceder privilégios amplos.

## Comandos para execução posterior

Execute apenas depois de confirmar as condições acima e substituir os valores
pelos do cluster descartável. Instalar dependências pode exigir rede; não foi
feito nesta preparação.

```sh
cd /private/tmp/anjolav-catalogo-anexos
npm --prefix services/core-api ci --omit=dev --ignore-scripts
export ANJOLAV_E2E_ISOLATED=CLUSTER_DESCARTAVEL_LOCAL_SEM_PRODUCAO
export ANJOLAV_E2E_SOCKET=/caminho/absoluto/real/do/socket
export ANJOLAV_E2E_PORT=5432
export ANJOLAV_E2E_TEMPLATE=anjolav_acl_clone_exemplo
export ANJOLAV_E2E_ADMIN_USER=administrador_do_clone
export ANJOLAV_E2E_API_USER=anjolav_api_login
export ANJOLAV_E2E_CATALOG=false
# Se necessário, forneça ANJOLAV_E2E_ADMIN_PASSWORD e ANJOLAV_E2E_API_PASSWORD
# por meio seguro, sem incluir credenciais no histórico do shell.
node --test scripts/postgres/acl-lab/e2e-auth-clientes-catalogo.mjs
```

Para adaptar ao laboratório anteriormente descrito como contêiner PostgreSQL
sem rede na VPS, o operador pode executar **um único comando** abaixo no host,
após substituir o nome do contêiner e os valores de socket, banco e roles pelos
reais do laboratório. Esse exemplo só funciona se Node 24+, o checkout e as
dependências `services/core-api/node_modules` já estiverem disponíveis dentro do
contêiner em `/laboratorio/anjolav` e os dois logins conseguirem autenticar
pelo socket local. Nenhuma dessas condições foi verificada nesta preparação.
Não instale Node, remonte volumes ou altere autenticação em um contêiner em uso;
se esses requisitos faltarem, prepare outro contêiner descartável e isolado.

```sh
docker exec -i --workdir /laboratorio/anjolav \
  --env ANJOLAV_E2E_ISOLATED=CLUSTER_DESCARTAVEL_LOCAL_SEM_PRODUCAO \
  --env ANJOLAV_E2E_SOCKET=/var/run/postgresql \
  --env ANJOLAV_E2E_PORT=5432 \
  --env ANJOLAV_E2E_TEMPLATE=anjolav_acl_clone_exemplo \
  --env ANJOLAV_E2E_ADMIN_USER=postgres \
  --env ANJOLAV_E2E_API_USER=anjolav_api_login \
  --env ANJOLAV_E2E_CATALOG=false \
  LABORATORIO_POSTGRES_DESCARTAVEL \
  node --test scripts/postgres/acl-lab/e2e-auth-clientes-catalogo.mjs
```

Esse comando pressupõe autenticação local adequada já configurada no laboratório;
não coloque senhas diretamente em argumentos `docker exec`. Se for necessário
outro mecanismo de credenciais, prepare-o de forma segura no laboratório antes
da execução. `ANJOLAV_E2E_CATALOG=false` é o padrão e testa a indisponibilidade
do catálogo. Para também exercitar consultas, paginação e isolamento do catálogo,
use `true` somente após revisar sua RLS; isso altera o grant de colunas na cópia
descartável, não no template. Uma falha nesse modo não aciona fallback silencioso.

O ensaio cria uma cópia do template com nome aleatório, insere a fixture,
inicia a API exclusivamente em `127.0.0.1` numa porta temporária e tenta
remover apenas a cópia criada, após conferir nome e OID. Não encerra outras
conexões. Se for interrompido ou a limpeza falhar, pode sobrar um banco
`anjolav_e2e_*`; confira cluster, nome e conteúdo antes de removê-lo manualmente.
O descarte da cópia é a reversão de todas as transações confirmadas do ensaio;
não é um `ROLLBACK` SQL único, que não alcançaria as conexões HTTP independentes.

O preparo da fixture desativa triggers somente durante sua transação na cópia,
pois há funções em quarentena, e preenche explicitamente o índice de busca.
Logo, não valida triggers, integridade por chaves estrangeiras ou caminhos de
escrita do ERP. Tampouco cobre MFA, interface de navegador, bootstrap de
produção, anexos, políticas fora dos cenários exercitados ou dados reais.
Conserve as flags de catálogo e anexos desligadas por padrão até validação e
revisão dos privilégios e políticas do ambiente de destino.
