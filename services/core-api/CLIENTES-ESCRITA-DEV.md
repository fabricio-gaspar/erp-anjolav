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
assinatura instalada no banco antes de acessar as tabelas. A assinatura também
inclui RLS, policies e ACLs das sete tabelas de contexto de autorização, bem
como ACLs dos schemas de resolução. Antes de instalar, o script confere as
policies esperadas do owner de contexto, RLS ativa e seus grants por coluna.
Alterações posteriores desses metadados bloqueiam as operações de cadastro;
isso não é uma auditoria de todas as dependências do sistema.

A assinatura é fixada durante a instalação: a versão alterada do SQL não
atualiza instalações anteriores. Para ensaiá-la, recrie o clone descartável a
partir do esquema anterior à etapa 10 e aplique a etapa novamente; não remova as
travas nem force a atualização em um banco divergente.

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

## Evidência local de 01/12/2026

Em um contêiner PostgreSQL 17.12 sem rede e sem porta publicada, foi restaurado
somente o dump local de esquema `anjolav-clientes-acl-verify-schema.sql`
(SHA-256 `dc669cf9b28afcf5926020cfcb19ae94b5f4501ce10cc0c3a3ac9c21e194750d`).
Não se verificou sua correspondência com o banco DEV atual. O instalador
atualizado aceitou essa estrutura e rejeitou, em ensaios separados, RLS de
membership desabilitada, policy de membership ampliada e grant SELECT de tabela
ampliado para o owner de contexto. A primeira dessas rejeições foi testada antes
da última ampliação do instalador; as outras duas foram testadas na versão final.

O teste HTTP de clientes passou com o esquema e os gatilhos reais, usuários e
registros fictícios: criação e edição nas duas áreas, endereços, busca,
duplicidade, concorrência, isolamento de empresa/área e ACLs restritas. No mesmo
ensaio, alterações de RLS, policy, ACL, schema e gatilho produziram bloqueio;
antes da correção, desabilitar a RLS de membership retornava HTTP 200. A fixture
inicial desliga triggers enquanto insere os dados artificiais; as operações de
cadastro testadas depois usam os triggers ativos. A cópia usada pelo teste é
descartada, não revertida como uma única transação.

A suíte da API em contêiner sem rede teve 70 testes aprovados e 4 ignorados por
configuração. O ensaio não cobre navegador, MFA em todos os perfis, dados reais,
efeitos dos gatilhos em outros módulos nem equivalência com outras versões do
esquema. Nome do banco, marcador e fingerprint não provam isolamento físico nem
substituem auditoria de dependências; não são autorização para aplicar em DEV
integrado, VPS ou MAIN.
