# Ensaio único: Caddy, HTTPS, socket e anexos DEV

Este roteiro prepara **um único `test(...)` agregado** em `e2e-caddy-https-anexos-unico.mjs`. A execução futura conta como **um teste** no limite global de cinco; ela não é iniciada por este documento, CI ou implantação. Não execute em VPS, produção, host compartilhado ou com dados reais. Não execute em repetição automática. O ensaio ainda não foi executado nem homologado.

## Cobertura prevista

O próprio processo cria uma cópia descartável do template sintético PostgreSQL 17, instala dados inventados na cópia, inicia a API HTTP real em socket Unix privado e sobe uma instância Caddy descartável, com a definição candidata do repositório adaptada apenas para o caminho temporário do socket. Um segundo socket Unix recebe HTTPS com certificado temporário autossinado; o cliente verifica certificado, SAN e SNI para `dev.anjolav.wfdigital.com.br`. Não há portas TCP, DNS, alteração do trust store, ACME, acesso à internet nem contato com o Caddy do host. O Caddy usa `admin off`, `auto_https off` e somente HTTP/1, sem listener QUIC.

Dentro do mesmo teste são previstas a listagem e leitura autenticadas, outra empresa que tem permissão em sua própria empresa, perfil sem módulo, token ausente, origem diferente ou ausente, Host diferente, acesso direto sem o marcador do proxy, rota não permitida, bucket não permitido, cookie seguro, refresh, logout e sessão revogada. Os bytes autorizados são confrontados com tamanho/hash/manifesto; corromper o objeto fictício deve resultar em erro sem retornar o conteúdo. O teste usa o serviço, transação, sessão e RLS reais da API, não mocks. Consultas de isolamento confirmam que a API e as tabelas de anexos e objetos estão sujeitas a RLS.

## Pré-condições obrigatórias

1. Execute somente em laboratório descartável controlado, isolado da rede e de qualquer servidor real, com sistema de arquivos local privado, sem acesso a volumes, Docker socket, credenciais ou bancos reais. O Caddy e o OpenSSL precisam ser binários confiáveis dentro desse ambiente; não devem iniciar outros serviços. Idealmente isole também o namespace de rede e os processos. O marcador exigido pelo script e o nome do banco **não provam isolamento**.
2. Use cluster PostgreSQL 17 local descartável, escutando exclusivamente em diretório de socket Unix próprio, sem outras conexões e sem bancos de produção. O usuário administrativo precisa ter permissão para criar e remover apenas cópias nesse cluster, e para preparar a fixture; a conexão da API deve ser usuário distinto e não privilegiado membro de `anjolav_api`. As ACLs candidatas 01–05 precisam existir no template de laboratório, inclusive a policy de listagem da etapa 05. Aplique-as apenas na preparação desse cluster isolado, nunca na VPS ou MAIN. O ensaio confere alguns owners, RLS e hashes, sem constituir auditoria completa.
3. O template `anjolav_acl_clone_*` deve conter apenas esquema e metadados de laboratório, **sem qualquer dado pessoal ou operacional real em nenhuma tabela**. O script recusa o template se encontrar linhas nas principais tabelas de usuários, empresas, clientes, ordens, anexos, objetos, permissões ou sessões; essa checagem parcial não garante que tabelas não verificadas estejam vazias. A fixture desliga triggers apenas em transações da própria cópia criada. Ela não valida triggers, integridade referencial ou operações de escrita da aplicação.
4. Node compatível com a API, dependência `pg` do diretório `services/core-api`, Caddy 2 compatível com `bind unix` e OpenSSL com `req -addext` já instalados. Identifique seus caminhos absolutos confiáveis; nenhuma instalação é feita pelo ensaio. Consulte [bind Unix do Caddy](https://caddyserver.com/docs/caddyfile/directives/bind) e [opções globais](https://caddyserver.com/docs/caddyfile/options).
5. Crie previamente apenas dentro do laboratório um diretório temporário local absoluto, sem symlinks nem espaços, pertencente ao UID do ensaio, modo 0700, com pais confiáveis. Use caminho curto: sockets têm limite de 100 bytes no script. Configure `ANJOLAV_E2E_TMP_ROOT` para ele. Os arquivos temporários, certificados e chaves são fictícios e não são compartilhados com o object-store real. O script rejeita diretório inseguro e registra sua identidade antes de removê-lo.

Configure no ambiente **do laboratório isolado**:

```sh
export ANJOLAV_E2E_ISOLATED=CLUSTER_DESCARTAVEL_LOCAL_SEM_PRODUCAO
export ANJOLAV_E2E_HTTPS_UNIX=SOMENTE_CLONE_SINTETICO_SEM_REDE
export ANJOLAV_E2E_SOCKET=/caminho/curto/socket-postgres
export ANJOLAV_E2E_PORT=5432
export ANJOLAV_E2E_TEMPLATE=anjolav_acl_clone_sintetico
export ANJOLAV_E2E_ADMIN_USER=admin_do_cluster_descartavel
export ANJOLAV_E2E_API_USER=login_api_descartavel
export ANJOLAV_E2E_TMP_ROOT=/caminho/curto/temporario_privado
export ANJOLAV_E2E_CADDY_BIN=/caminho/absoluto/caddy
export ANJOLAV_E2E_OPENSSL_BIN=/caminho/absoluto/openssl
# Se necessárias, forneça ANJOLAV_E2E_ADMIN_PASSWORD e ANJOLAV_E2E_API_PASSWORD
# por mecanismo privado do laboratório; não use senhas reais nem grave no Git.
```

A porta informada é a porta lógica do servidor PostgreSQL no nome do socket Unix, não uma porta TCP aberta pelo ensaio. Quando o laboratório estiver preparado, a única invocação futura é:

```sh
node --test scripts/postgres/acl-lab/e2e-caddy-https-anexos-unico.mjs
```

## Limites e limpeza

A API é construída com `createApiServer` e escuta diretamente no socket temporário protegido pelo diretório 0700. O ensaio **não** executa o bootstrap de `index.mjs`, as verificações de ACL/modo 2770 do socket de implantação, o Compose, a criação de grupos distintos API/Caddy nem o snippet na configuração real do host. Caddy e API compartilham o UID no laboratório. O cliente HTTPS usa socket Unix com Host, Origin e SNI explícitos: não é um navegador e não valida CORS/armazenamento de tokens no frontend, roteamento público, DNS ou certificados ACME. O ensaio não valida revogação concorrente, integridade do provisionador de arquivos, ACLs transitivas completas ou resistência a um usuário local membro do grupo do socket. A efetiva integração e os controles do host exigem revisão própria futura.

Em `finally`, o processo tenta encerrar o Caddy e servidor, fechar conexões, remover apenas o banco aleatório se OID/nome corresponderem e apagar somente o diretório temporário de identidade confirmada. Se houver crash, SIGKILL, erro de encerramento ou limpeza incompleta, cópia e arquivos podem permanecer; inspecione o laboratório antes de qualquer remoção manual. A limpeza não altera o template e não substitui isolamento.
