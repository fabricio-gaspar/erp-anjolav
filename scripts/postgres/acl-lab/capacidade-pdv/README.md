# Capacidade do PDV — preparação isolada

Base: `b6c2c1a2a90ffd8bb491c3f082aa2a3b65f6ccb4`. A consulta operacional candidata foi implementada na API e na UI DEV, mas está desligada por padrão e não foi instalada em banco persistente. O inventário é somente de catálogo e não foi executado em banco algum. Antes de executá-lo, confirme que o destino é um clone descartável independente; nome de banco não comprova isolamento. A saída contém informações de segurança e deve ser protegida.

## Contrato observado na origem

- O limite ativo específico da data prevalece sobre o padrão ativo do setor. Sem nenhum deles, `configured=false`, `limit=null`, `reserved=0` e `available=null`.
- Com limite, a reserva é a soma das quantidades dos itens de ROLs não cancelados na data; doméstico inclui classificações `domestico` e `residencial`, industrial inclui `industrial`. Todas as junções incluem o tenant. Disponível é o maior entre zero e limite menos reserva.
- Configuração exige administrador da empresa. O ajuste diário aceita inteiro positivo até 999.999.999; o padrão da função legada aceita decimais, embora a interface atual exija inteiro até 999.999.999. Preservar os dados decimais existentes ao projetar o contrato.
- A consulta é apenas uma fotografia: o lançamento tem de validar novamente sob lock no servidor. A criação doméstica própria não oferece exceção, coleta, delivery ou pagamento na entrada. O caminho industrial anterior permanece em quarentena.

## Bloqueios para concluir

1. Reconciliar grants, owners, funções de contexto, policies permissivas e restritivas e dependências transitivas. Comprovar por testes negativos e positivos que a role da consulta vê **todos** os ROLs e itens pertinentes, sem acessar outra empresa/área. RLS ativa isoladamente não prova completude de agregado. Não executar as funções legadas de quarentena para contornar esse problema.
2. Inventariar gatilhos/regras e comprovar auditoria e rollback nas escritas administrativas, inclusive alterações concorrentes e estados de resposta desconhecida. A tabela diária tem gatilho de auditoria na origem; não o desabilitar. Rever também mudanças simultâneas de limite e de ROL e os locks de todos os caminhos de escrita, incluindo os legados.
3. Preparar grants mínimos em clone e revisar autenticação, tenant, módulo, área, administrador, MFA, RLS, isolamento, dados decimais e concorrência no esquema completo. A parametrização administrativa ainda não foi migrada.

Nenhuma alteração foi feita no DEV persistente, VPS, MAIN ou no site publicado. O inventário não é uma auditoria completa: não cobre SQL dinâmico, todas as dependências transitivas, nem garante que os dados estejam visíveis.

## Incremento de consulta

A API oferece `POST /v1/pdv/capacity` com sessão própria, escopo de empresa e área, módulo Caixa, funcionário ativo, RLS e guarda da definição candidata. A UI DEV apresenta a fotografia e permite atualizá-la; o lançamento continua responsável pela validação transacional. Os opt-ins são `ANJOLAV_PDV_CAPACITY_READ_ENABLED=true` e `VITE_DEV_PDV_CAPACITY_READ=core`; também exigem PDV e ambiente development. Não ativar antes da revisão.

`consulta-candidata.sql` contém a função candidata, sem provisionamento de role, grants ou policies para DEV. A função exige uma policy de leitura integral por tenant para sua role e recusa policies restritivas aplicáveis que poderiam ocultar itens; a API também confere owner, hash, ACL, contexto e função esperada. Esses guards não substituem a auditoria das dependências, demais privilégios, integridade das relações ou dos fluxos concorrentes. O hash foi obtido em PostgreSQL 17; divergências bloqueiam a consulta. O candidato deve ser instalado apenas em laboratório descartável.

`teste-descartavel.sql` foi executado em PostgreSQL 17 isolado, sem rede, com funções de autenticação e tabelas sintéticas. Verifica precedência, doméstico e industrial, isolamento de tenant e área, módulo, capacidade excedida, policy ausente e policy restritiva. Não demonstra os grants, as políticas, os dados ou a integração HTTP com autenticação real do DEV. Não houve ensaio de concorrência ou escrita de configurações nesta rodada.
