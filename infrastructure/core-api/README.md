# API própria AnjoLav

Esta pasta executa a API interna do AnjoLav sobre o PostgreSQL 17 já separado
por ambiente. Ela não expõe a porta do banco nem coloca credenciais no navegador.
Cada instância da API fica na mesma rede Docker privada do respectivo banco e
escuta somente em `127.0.0.1` no host; um proxy HTTPS é a única entrada externa.

## O que já está coberto

- login por e-mail ou login cadastrado;
- sessões curtas em JWT e refresh token HTTP-only com rotação;
- logout local e global;
- ativação obrigatória das contas copiadas sem hash de senha;
- troca e recuperação de senha;
- MFA TOTP criptografado com AES-256-GCM e proteção contra reutilização de código;
- contexto de empresa e segurança carregado dentro de uma transação PostgreSQL;
- papel `anjolav_api` sem privilégio de dono, timeouts e pool limitado a oito conexões;
- health checks `/healthz` e `/readyz`.

A interface pública ainda não é redirecionada para esta API nesta etapa. Isso
preserva o ERP publicado enquanto os contratos de cada domínio são convertidos
e homologados no ambiente DEV.

## Provisionamento por ambiente

No servidor, depois de aplicar a migration da API no banco correto:

```bash
install -d -m 700 /srv/anjolav/dev/secrets
chmod +x infrastructure/core-api/provision-api-role.sh
infrastructure/core-api/provision-api-role.sh dev /srv/anjolav/dev/secrets
chmod +x infrastructure/core-api/prepare-api-secrets.sh
infrastructure/core-api/prepare-api-secrets.sh dev /srv/anjolav/dev/secrets
```

O script cria somente o login técnico `anjolav_api_login`, sem superusuário,
herda apenas o papel limitado `anjolav_api` e gera a URL de conexão exclusiva
da API. Ele nunca usa a senha do dono do schema para a aplicação. O segundo
script gera os quatro segredos criptográficos e deixa somente o usuário do
contêiner da API (GID `1000`, configurável por `ANJOLAV_API_RUNTIME_GID`) apto
a lê-los.

Copie `.env.example` para `/srv/anjolav/dev/core-api.env`, ajuste somente URLs
e limites, e valide as permissões:

```bash
chmod 600 /srv/anjolav/dev/core-api.env
stat -c '%a %U:%G %n' /srv/anjolav/dev/secrets/api_*
docker compose --env-file /srv/anjolav/dev/core-api.env -f infrastructure/core-api/compose.yaml config
```

## Implantação em DEV

1. Aplique primeiro a mesma revisão de migration em `anjolav_dev` com o runner
   versionado (`npm run db:migrate`).
2. Provisione o papel técnico e os secrets, como acima.
3. Suba a API pela revisão homologada:

```bash
docker compose --env-file /srv/anjolav/dev/core-api.env -f infrastructure/core-api/compose.yaml up -d --build
curl --fail --silent http://127.0.0.1:18080/readyz
```

4. Somente depois conecte uma rota HTTPS exclusiva de DEV e faça os testes de
   autenticação, autorização entre empresas e MFA.

MAIN segue o mesmo procedimento **apenas** após a promoção da revisão de DEV,
backup recuperável e smoke test. Nunca copie dados de DEV para MAIN.

## Ativação de contas existentes

Como os hashes do provedor anterior não fazem parte da cópia do PostgreSQL,
as contas migradas ficam em ativação obrigatória. Gere o link uma vez e entregue
somente ao titular por canal seguro:

```bash
node services/core-api/scripts/issue-activation-token.mjs --login pessoa@empresa.com --issued-by administrador
```

O comando não envia e-mail por conta própria. A integração de e-mail será
habilitada quando o provedor e suas credenciais forem configurados no backend.
