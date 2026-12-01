# AnjoLav CORE DEV na Hostinger

O Caddy do host termina TLS em `dev.anjolav.wfdigital.com.br`. O frontend estático e a API compartilham a origem. O Caddy lê apenas o diretório da release e acessa a API por `/run/anjolav-dev-api/api.sock`. API e PostgreSQL ficam na rede Docker interna exclusiva do DEV, sem portas publicadas.

A indicação de acesso é o IP da conexão ao Caddy (`remote_ip`). Configure `ANJOLAV_DEV_ALLOWED_PEERS` com os CIDRs de saída da VPN restrita aos operadores autorizados, separados por espaços. Use endereços específicos e confira IPv4 e IPv6. A lista vazia resulta em 403 para todo o site. Cabeçalhos enviados pelo cliente não concedem acesso. A topologia pressupõe TLS direto no Caddy, com DNS sem proxy intermediário. A aplicação continua exigindo sua própria autenticação, MFA conforme a política e autorização por empresa, área e operação. Os ativos chamados de públicos no CORE também passam pela allowlist da VPN.

## Preparar a release

1. Confira a configuração do host em uma janela autorizada. Identifique o bloco DEV existente, os imports do Caddy, a rede privada, os contêineres e a release ativa. Guarde o bloco anterior com seus imports, o caminho anterior do frontend, a versão da imagem da API e a configuração efetiva do serviço em armazenamento privado. Confirme que MAIN, `wa`, `ia` e `prospect` têm blocos independentes. Teste primeiro com banco e catálogos sintéticos em ambiente descartável.
2. Gere o artefato do frontend em um diretório novo. O exemplo inclui PDV, diretório de clientes, estoque, produção, funcionários, anexos legados e ativos importados. Ative as flags correspondentes da API somente nos ambientes onde cada módulo já foi homologado. A leitura de clientes e de serviços do PDV precisa respectivamente das flags de detalhes e catálogo.

```bash
docker build -f infrastructure/frontend/Dockerfile.dev --target artifact \
  --build-arg VITE_DEV_PDV=core --build-arg VITE_DEV_CUSTOMERS=core \
  --build-arg VITE_DEV_STOCK=core --build-arg VITE_DEV_PRODUCTION=core \
  --build-arg VITE_DEV_EMPLOYEE_MANAGE=core --build-arg VITE_DEV_PUBLIC_ASSETS=core \
  --build-arg VITE_DEV_ORDER_ATTACHMENTS=core --build-arg VITE_DEV_ATTACHMENTS_HTTPS_PROXY=caddy-uds \
  --output type=local,dest=/tmp/anjolav-core-dev-release .
```

3. Instale apenas o resultado do build em um diretório de release dedicado, legível pelo usuário do Caddy e gravável somente pelo operador de deploy. Prepare `ANJOLAV_DEV_FRONTEND_ROOT` com o caminho absoluto dessa release, ou use o padrão `/srv/anjolav/dev/core-frontend/current` com troca atômica do link. Mantenha a release anterior para o rollback.
4. Reutilize a preparação de catálogos, permissões, grupo dedicado e socket descrita no guia de anexos. O Caddy precisa somente de leitura na release e acesso ao socket. Compare o UID/GID no host e no contêiner, os modos e ACLs dos ancestrais de `/run/anjolav-dev-api` e a configuração que recria o diretório em reboot. Os catálogos importados e segredos DEV ficam fora do checkout. [HTTPS de anexos DEV](../core-api/HTTPS-ANEXOS-DEV.md)
5. No arquivo privado de ambiente da API DEV, use os valores abaixo e os caminhos/segredos próprios do ambiente. Defina `ANJOLAV_DOCKER_NETWORK` com o nome observado da rede que contém exclusivamente os serviços DEV autorizados. Somente o override opcional de ativos públicos precisa do catálogo público importado e da origem legada.

```dotenv
ANJOLAV_ENV=dev
ANJOLAV_APP_ENV=development
APP_ORIGIN=https://dev.anjolav.wfdigital.com.br
CORS_ORIGINS=https://dev.anjolav.wfdigital.com.br
COOKIE_SECURE=true
TRUST_PROXY=false
AUTH_TOKEN_DELIVERY=disabled
ANJOLAV_PRIVATE_FILES_ENABLED=true
ANJOLAV_PRIVATE_FILES_HTTPS_PROXY_ENABLED=true
ANJOLAV_ADMIN_ACTIVATION_ENABLED=false
ANJOLAV_CUSTOMER_WRITE_ENABLED=false
ANJOLAV_DEV_DB_ATTACHMENTS_ENABLED=false
ANJOLAV_PDV_OFFLINE_ENABLED=false
```

Use os overrides de arquivos nesta ordem. O primeiro trecho gera apenas o modelo efetivo. Rode com Compose compatível com `!reset` e confira a saída antes de iniciar a API. Acrescente `compose.public-assets-dev.yaml` ao final se usar o catálogo público.

```bash
dev_compose() {
  docker compose --env-file /srv/anjolav/dev/core-api.env \
    -f infrastructure/core-api/compose.yaml \
    -f infrastructure/core-api/compose.files-dev.yaml \
    -f infrastructure/core-api/compose.files-https-dev.yaml "$@"
}
dev_compose config --format json | jq -e '
  .name == "anjolav-api-dev"
  and (.services["core-api"].ports // [] | length == 0)
  and (.services["core-api"].networks | keys == ["anjolav_internal"])
  and .networks.anjolav_internal.external
  and .services["core-api"].environment.ANJOLAV_PRIVATE_FILES_HTTPS_PROXY_REQUIRED == "true"
  and .services["core-api"].environment.TRUST_PROXY == "false"
'
read -r dev_network < <(dev_compose config --format json | jq -er '.networks.anjolav_internal.name')
docker network inspect --format '{{.Internal}} {{range .Containers}}{{.Name}} {{end}}' "$dev_network"
```

O primeiro campo de `docker network inspect` deve ser `true`. Confira os membros e, no contêiner PostgreSQL DEV, a ausência de portas no host. A variável de rede externa do Compose referencia a rede existente. O Caddy fica no host, fora da rede do PostgreSQL. Se o Caddy instalado estiver em contêiner, revise primeiro a identidade e as montagens do frontend e do socket nessa topologia.

Para o build completo do exemplo, as flags correspondentes são `ANJOLAV_PDV_ENABLED`, `ANJOLAV_CATALOG_READ_ENABLED`, `ANJOLAV_CUSTOMER_DETAILS_ENABLED`, `ANJOLAV_STOCK_ENABLED`, `ANJOLAV_PRODUCTION_FLOW_ENABLED`, `ANJOLAV_EMPLOYEE_MANAGE_ENABLED` e `ANJOLAV_PUBLIC_ASSETS_ENABLED`. Se a homologação cobrir apenas parte dos módulos, retire as opções do frontend correspondentes às flags que ficaram desligadas.

## Revisar e ativar somente o bloco DEV

1. Coloque o [bloco DEV](dev-core.site.caddy) e o [snippet de anexos](dev-anexos.snippet.caddy) juntos em um diretório fora dos globs já importados. Substitua o bloco DEV existente por um único import explícito do arquivo `dev-core.site.caddy` no nível principal do Caddyfile. Mantenha uma única definição do snippet e confira a ordem e a exclusividade do hostname. O Caddy deve resolver a allowlist e o caminho do frontend no ambiente usado pelo serviço no reload.
2. Com o bloco DEV ainda fechado, inicie a API candidata na rede DEV confirmada com `dev_compose up -d --build core-api`. Se o perfil incluir ativos públicos, passe também seu `-f` antes de `up`. Confira `/healthz` e `/readyz` direto no socket. Valide a configuração **completa** do Caddy com o mesmo ambiente do serviço e confira no modelo adaptado quais CIDRs foram carregados. Confira a configuração de logs globais antes do reload.

```bash
curl --fail --unix-socket /run/anjolav-dev-api/api.sock http://localhost/healthz
curl --fail --unix-socket /run/anjolav-dev-api/api.sock http://localhost/readyz
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
```

3. Em homologação autorizada, use o reload do serviço, por exemplo `systemctl reload caddy` se essa for a unidade confirmada. Confirme certificado válido para o hostname e teste de dentro e de fora da VPN, por IPv4/IPv6 conforme os DNS publicados. De fora, exija 403 para `/`, um asset real, `GET /v1/auth/context` e `POST /v1/files/read`, inclusive com cabeçalhos de IP encaminhado. De dentro, confirme o frontend por link direto, 401 da API sem sessão em `GET /v1/auth/context`, 404 para `/v1`, métodos indevidos, rotas desconhecidas e `/readyz`. Em seguida verifique login/MFA e um fluxo de leitura de cada módulo com contas e objetos fictícios. Confirme que os demais virtual hosts preservaram seus endpoints e certificados. Mantenha o mesmo controle de rede antes de qualquer acesso ao clone que contém dados reais.

### Escopo das rotas

O Caddy encaminha autenticação e contexto, catálogo, clientes e endereços, PDV, produção, estoque, funcionários, ativos, anexos e leituras de faturamento industrial. As flags da API e as permissões do banco continuam aplicadas. Edição de clientes e endereços, registro de posição no PDV e leitura de faturamento industrial têm rotas na API. O build estático pode habilitar os formulários de dados e endereços de clientes em DEV HTTPS por opt-in específico; veja [Cadastro de clientes DEV](../../src/dev/CLIENTES-ESCRITA-DEV.md). As telas CORE hospedadas também não chamam o endpoint de posição do PDV nem os endpoints de faturamento industrial. O Caddy devolve 404 para ativação/recuperação manual e emissão/quitação industrial. O backend ainda bloqueia as escritas industriais incondicionalmente. Anexos PostgreSQL e fila offline exigem opt-ins adicionais tanto na API quanto no build.

## Rollback

1. Em caso de falha de isolamento ou exposição, substitua primeiro apenas o arquivo importado para DEV pelo bloco abaixo. Valide o Caddyfile completo e recarregue pelo serviço. Confira 403 na raiz, em um asset e na API fora da VPN. Se o reload falhar, isole imediatamente o acesso DEV na borda ou pare somente a API candidata. Se o frontend já estiver em exposição, retire também a release candidata do caminho servido e confirme o bloqueio de ambos.

```caddyfile
https://dev.anjolav.wfdigital.com.br {
	log_skip
	header Cache-Control "no-store"
	respond 403
}
```

2. Com DEV fechado, restaure os arquivos de configuração anteriores do DEV, o ponteiro da release e a imagem/configuração anterior da API. Se não havia API DEV servida pelo Caddy, mantenha o bloco de 403 e pare o serviço candidato através do projeto Compose DEV. Preserve a rede, o banco e os catálogos. Verifique o socket e seu processo antes de tratar um socket órfão conforme o guia de anexos.
3. Valide a configuração restaurada. Reabra somente se o estado anterior bloquear frontend e API fora da VPN. Repita o teste de fora, de dentro e dos outros hosts. O rollback de proxy e aplicação não desfaz escritas já confirmadas no PostgreSQL. Qualquer restauração de dados é uma operação separada.

## Evidência local

Depois de gerar `dist` com as flags acima, execute `node infrastructure/caddy/smoke-dev.mjs caddy dist` com Node 24, Caddy e OpenSSL. O teste usa TLS no loopback e uma API sintética descartável sobre socket Unix. [Resultados da revisão](CORE-DEV-EVIDENCIA.md)
