# Cadastro e edição de clientes no PostgreSQL DEV

Os formulários de dados e endereços usam a sessão da API própria para criar,
consultar e editar cadastros domésticos e industriais. A API verifica a empresa
ativa, o módulo de clientes e a área. A role `anjolav_api` grava apenas as colunas
do formulário sob RLS. O vínculo de um cliente ou endereço com sua empresa fica
fixo, assim como a operação do cliente e o cliente pai do endereço.

O banco mantém o índice do PDV e verifica duplicidade de nome e telefone pelos
gatilhos existentes. O índice único de CPF/CNPJ normalizado cobre toda a empresa,
inclusive clientes inativos e de outra área. Os dois tipos de duplicidade
retornam HTTP 409 sem identificar o cadastro conflitante. A FK composta garante
que endereço e cliente pertençam à mesma empresa. Os gatilhos de endereço
normalizam o CEP, definem o primeiro endereço como principal e fazem a troca sob
o mesmo lock transacional. O índice único garante um único principal ativo.

## Instalação e verificação local

Use PostgreSQL 17 em um cluster DEV isolado com a estrutura revisada, incluindo
quarentena e contexto de autenticação das etapas 01–02 do laboratório. Aplique
`scripts/postgres/acl-lab/10-clientes-escrita-dev.sql` em um banco
`anjolav_acl_clone_<sufixo>` pelo socket local. O SQL exige o marcador na mesma
sessão e aborta a transação se as definições de gatilhos, policies ou constraints
divergirem das verificadas.

```sh
psql -X -U postgres -d anjolav_acl_clone_customer_write \
  -c "SET anjolav.acl_clone_guard = 'CLONE_ISOLADO_SEM_PRODUCAO'" \
  -f scripts/postgres/acl-lab/10-clientes-escrita-dev.sql
```

A aplicação transfere os gatilhos de duplicidade, busca e proteção de preços
para papéis exclusivos sem login. A função compartilhada de atribuição de tenant
mantém seu owner. Para a API, as duas tabelas de cadastro usam uma verificação de
tenant invoker. A policy de endereços usa o cliente visível sob RLS e conserva
o caminho anterior para as demais roles. Cada operação de cadastro confere a
assinatura instalada no banco antes de acessar as tabelas.

Habilite `ANJOLAV_CUSTOMER_WRITE_ENABLED=true` e
`ANJOLAV_CUSTOMER_DETAILS_ENABLED=true` na API development. As flags e origens de
frontend estão em [Clientes no ERP com API própria](CLIENTES-ERP-INTEGRACAO-DEV.md).

O teste abaixo usa o HTTP real, o serviço de autenticação e a role restrita.
Execute no loopback do cluster descartável, com o banco preparado sem cadastros
e o login de teste `anjolav_lab_api` autorizado a assumir `anjolav_api`. O ensaio
cria e remove uma cópia temporária com dados fictícios.

```sh
ANJOLAV_E2E_ISOLATED=CLUSTER_DESCARTAVEL_LOCAL_SEM_PRODUCAO \
ANJOLAV_E2E_TEMPLATE=anjolav_acl_clone_customer_write \
node --test scripts/postgres/acl-lab/e2e-clientes-escrita-dev.mjs
```

Guarde a versão anterior do clone antes de aplicar o SQL. Para reverter uma
instalação confirmada, restaure essa versão no cluster descartável.
