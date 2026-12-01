# Sincronização final para um novo banco de MAIN

O procedimento faz uma captura nova do PostgreSQL e do Storage oficiais, salva um backup de `anjolav_main` e restaura a captura em um banco candidato isolado. O candidato e seu diretório de arquivos são preparados para conferência. A origem e o banco anterior são consultados em leitura. O procedimento termina antes da troca da aplicação.

## Preparar a janela

1. Use Node do projeto, dependências instaladas e os clientes PostgreSQL 17 `pg_dump` e `pg_restore` no `PATH`. Execute de um host administrativo com espaço para os dois dumps, os arquivos e o banco restaurado. Reserve um diretório pai privado (`0700`), com caminho absoluto canônico, em armazenamento protegido e fora do repositório.
2. Disponibilize dois sockets Unix distintos e acessíveis a partir do executor. O primeiro aponta para o PostgreSQL que contém o `anjolav_main` anterior. O segundo aponta para um cluster PostgreSQL 17 dedicado aos candidatos, sem TCP (`listen_addresses=''`), com codificação, locale, extensões e papéis compatíveis com a restauração. Isole também a saída de rede do processo do cluster candidato, mantendo a conexão oficial no executor. Os sockets precisam ser locais e pertencer a diretórios controlados pelo operador. O cluster candidato aceita somente os bancos padrão e candidatos de execuções anteriores. A role de manutenção precisa poder criar e restaurar o candidato com as extensões exigidas.
3. Obtenha as credenciais de leitura integral para o PostgreSQL oficial e o banco anterior. A leitura parcial sob RLS interrompe o procedimento. Use a conexão direta do projeto oficial ou o pooler em modo sessão, na porta 5432, com o certificado para verificar o servidor. Use uma credencial de Storage autorizada a ler também os buckets privados do mesmo projeto. Guarde as credenciais e os artefatos com as permissões do backup, pois os dumps contêm dados e material sensível de autenticação. [Conexão PostgreSQL do Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres), [Download de objetos do Storage](https://supabase.com/docs/reference/javascript/storage-from-download).
4. Para uma futura execução oficial autorizada, suspenda os escritores até a conferência final. Inclua API/PDV, fila offline, Auth, uploads, automações, webhooks, Edge Functions e jobs que alimentem a origem. Mantenha também o banco anterior sem novas gravações se ele integrar o ponto de retorno. A opção `--gravacoes-suspensas` registra a confirmação operacional. O snapshot do PostgreSQL fica associado ao dump e ao primeiro inventário, mas uma transação PostgreSQL não controla as gravações do Storage. [Snapshots do pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html).

## Executar

Configure as variáveis em um arquivo privado (`0600`) fora do Git. O exemplo usa a conexão direta e autenticação local por socket. Defina `ANJOLAV_PREVIOUS_PASSWORD` e `ANJOLAV_CANDIDATE_PASSWORD` no mesmo arquivo se exigidas pelos bancos locais.

```dotenv
ANJOLAV_SOURCE_HOST=db.uomhckyqghkcnctbdwvp.supabase.co
ANJOLAV_SOURCE_DATABASE=postgres
ANJOLAV_SOURCE_USER=postgres
ANJOLAV_SOURCE_PASSWORD=<credencial-do-banco-de-origem>
ANJOLAV_SOURCE_CA_FILE=/caminho/privado/supabase-ca.crt
ANJOLAV_STORAGE_BACKUP_KEY=<credencial-de-leitura-do-storage>
ANJOLAV_PREVIOUS_SOCKET=/caminho/socket-do-banco-anterior
ANJOLAV_PREVIOUS_PORT=5432
ANJOLAV_PREVIOUS_USER=<leitor-do-banco-anterior>
ANJOLAV_CANDIDATE_SOCKET=/caminho/socket-do-cluster-candidato
ANJOLAV_CANDIDATE_PORT=5432
ANJOLAV_CANDIDATE_USER=<administrador-do-cluster-candidato>
```

Informe um nome e um diretório inéditos a cada captura.

```sh
node --env-file=/caminho/privado/final-main.env \
  scripts/postgres/sync-final-main/run.mjs \
  --origem-oficial --gravacoes-suspensas \
  /caminho/privado/sync-main/20261201t2300 \
  anjolav_main_candidato_20261201t2300
```

O modo `--ensaio-local` substitui a conexão oficial por `ANJOLAV_SOURCE_SOCKET` e `ANJOLAV_SOURCE_PORT`, exige o banco `anjolav_sync_fixture` e aceita `ANJOLAV_STORAGE_URL` somente no loopback. O script de ensaio monta todo esse ambiente. Com PostgreSQL 17 no `PATH`, execute-o como usuário Unix comum.

```sh
node scripts/postgres/sync-final-main/ensaio.mjs
```

## Conferir os artefatos e preservar o retorno

- Exija saída 0 e `verified.json` com estado `dados_verificados`. Compare `comparison.json` e os inventários. O código confere colunas, quantidade e SHA-256 do conteúdo das tabelas ordinárias e particionadas, inclusive Auth e metadados do Storage. Também confere definição, `last_value` e `is_called` das sequências. Tabelas faltantes ou extras impedem o resultado. Views e materializações ficam fora da comparação de dados. Large objects e tabelas externas exigem tratamento antes que o procedimento consiga atestar igualdade.
- `storage.json` vincula o SHA-256 do dump ao inventário de buckets e aos IDs, chaves, versões, tamanhos e SHA-256 dos objetos de `storage.objects`. `files/` contém os bytes conferidos de todos os objetos inventariados, inclusive buckets públicos e privados, com nomes por ID. O procedimento baixa cada objeto duas vezes e relê a cópia em disco. A aplicação precisará consumir esse mapa ou converter os arquivos para o layout de armazenamento aprovado antes de servir requisições.
- `previous.dump` contém o backup lógico do banco anterior, com os metadados de owners e ACLs. Papéis globais, segredos e dependências de extensões devem estar disponíveis separadamente para uma recuperação independente. Preserve o banco, seu volume e as referências de configuração, e guarde os artefatos em armazenamento protegido. Antes de usar a captura numa virada, ensaie a restauração de `previous.dump` em um banco vazio de outro cluster compatível com `pg_restore --exit-on-error --single-transaction --dbname=<banco-isolado> previous.dump` e confira os dados operacionais. [Restauração PostgreSQL 17](https://www.postgresql.org/docs/17/app-pgrestore.html).
- `source.toc` e `restore.toc` registram a seleção efetiva da restauração. O dump candidato exclui publicações e assinaturas lógicas e os schemas `graphql`, `graphql_public` e `vault`. O script interrompe a captura se esses schemas tiverem linhas ou relações cujo conteúdo não possa ser atestado como vazio. A lista ignora somente entradas de extensão e comentário de `pg_graphql` e `supabase_vault`. A restauração candidata omite owners e ACLs da origem. Reconcilie papéis, ownership, grants, RLS, extensões e integrações antes de expor o banco à aplicação.
- Uma falha deixa o diretório privado e, se chegou a criá-lo, o banco candidato para inspeção. Use `commands.log` e `comparison.json` quando disponíveis. Corrija a causa, confirme de novo a janela e repita com nome e diretório novos. Antes de uma virada, a recuperação operacional consiste em retomar gravações no serviço que segue atendendo MAIN. Depois de uma eventual virada, concilie as gravações novas antes de regressar à origem anterior.

Para verificar dumps e arquivos após copiar os artefatos, execute no diretório da execução.

```sh
shasum -a 256 -c previous.sha256 source.sha256
if [ -s files.sha256 ]; then shasum -a 256 -c files.sha256; fi
```

Uma execução oficial bem-sucedida atesta somente os dados e arquivos capturados. A publicação continua condicionada ao gate `npm run check:postgres-cutover` e à homologação da aplicação e da leitura dos arquivos no ambiente candidato.
