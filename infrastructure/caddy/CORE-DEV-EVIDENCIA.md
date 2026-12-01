# Evidência local do CORE DEV

- Base da revisão `ba12183a6d08dfc306a0556b14d578aecf00877f`, checkout separado e branch `codex/hostinger-core-dev-https`.
- A consulta de publicação no Sites confirmou a versão oficial **342**, commit `586c9fc240fd162cbdd153ffa1f3fcd3cc6852c9`, com status `succeeded`. [Site oficial](https://anjolav-erp.fabriciogasparr.chatgpt.site)
- O build estático CORE passou no Node 24.22.0 e Vite 6.4.3 com as opções do [guia de rollout](CORE-DEV-HOSTINGER.md). O arquivo entregue `frontend-core-dev-ba12183.tar.gz` contém somente o resultado do build. SHA-256 `aceb5a8fd7fdf88e96e29a5c87eb6c74c3f65c90a0e910999ba3515085e14e95`.
- O Caddy 2.11.9 aceitou o arquivo final em Linux no Docker local com a rede desativada.
- O Compose 5.5.1 gerou o modelo DEV, incluindo o override opcional de ativos públicos, a partir de valores fictícios. Conferidos zero portas publicadas, uma rede externa referenciada, socket obrigatório, `TRUST_PROXY=false`, origem HTTPS única e quatro montagens somente leitura para arquivos e manifestos. O teste de modelo independe da existência da rede e das montagens na Hostinger.
- A suíte da CORE API registrou 29 testes aprovados, zero falhas e 3 integrações PostgreSQL ignoradas por configuração.
- O snippet legado, os scripts de anexos e `.github/workflows` conferem com a base.

## Teste HTTPS

Com o build CORE servido pelo Caddy 2.11.9 e uma API sintética em socket Unix local, o smoke test confirmou o asset JavaScript, a navegação por URL direta, a filtragem de métodos e caminhos, os cabeçalhos recebidos pelo upstream e o bloqueio de acesso antes do frontend e da API. As requisições ao socket testam o transporte e a allowlist. A suíte da API cobre separadamente os contratos HTTP.

```text
403 em 4 recursos com allowlist ausente
403 em 4 recursos com origem fora da allowlist
HTTPS local, build e SPA OK. 52 rotas chegaram ao socket, 21 retornaram 404 no Caddy.
Rollback fechado: 403 em 4 recursos inclusive para o IP da VPN.
```

O teste usou certificado efêmero no loopback com verificação de hostname. A instalação e o reload do Caddy na Hostinger, o certificado público, os CIDRs reais, a rede Docker ativa e a homologação com PostgreSQL continuam pendentes. A revisão foi local e o clone com dados reais ficou fora dos testes.
