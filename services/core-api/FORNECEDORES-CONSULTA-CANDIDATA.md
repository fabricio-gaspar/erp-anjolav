# Consulta de fornecedores no CORE DEV

Consulta por nome e paginação, com dados de contato e situação. As rotas da
interface são `/admin/cadastros/fornecedores` (central) e
`/industrial/fornecedores` (industrial). Não inclui cadastro, edição, arquivo,
contas ou os demais recursos do diretório legado.

A flag do frontend `VITE_DEV_SUPPLIERS=core` e a flag da API
`ANJOLAV_SUPPLIER_DIRECTORY_ENABLED=true` são opt-ins independentes e estão
desligadas por padrão. A API recusa a flag fora de `development`; com a flag
apagada, a rota retorna 404. O build Docker DEV aceita o argumento do frontend.
O Caddy DEV encaminha somente `POST /v1/suppliers/search` ao socket já protegido;
isso não habilita a API nem modifica nenhuma configuração implantada.

A API usa a sessão autenticada, papel `anjolav_api`, transação e RLS existentes;
exige empresa atual, área, módulo `produtos`, ator e clone com nome delimitado.
O teste do nome do banco não demonstra isolamento físico. A consulta repete as
restrições de ator, empresa, área e módulo no comando de dados, usa parâmetros e
retorna apenas as colunas necessárias. Os auxiliares de contexto são verificados
pelo mesmo guard usado em outros serviços CORE. A UI cancela consultas ao trocar
escopo e apaga seus dados ao trocar sessão.

## Condições para ensaio posterior

A integração de código não concede privilégios nem aplica migrações. Antes de
habilitar, auditar no clone físico as políticas e grants de `public.fornecedores`
e dos auxiliares de contexto. O papel da API precisa de SELECT apenas sobre
`id`, `tenant_id`, `nome`, `categoria`, `telefone`, `email` e `ativo`, além dos
privilégios de contexto existentes. Não conceder acesso amplo nem desativar RLS
para contornar falhas. Validar dois tenants, áreas, módulo, vínculo e MFA com
usuários fictícios. O catálogo restaurado, seus grants e dependências ainda não
foram verificados nesta rodada; uma negativa de acesso pode ser esperada até
que sejam auditados e preparados no clone.

O teste PostgreSQL usa fixture sintética, papel restrito e RLS reais, mas simula
os hashes/owner dos auxiliares auditados; portanto não valida a configuração do
clone DEV real. Nenhum banco existente, VPS ou MAIN foi acessado nesta rodada.

## Verificações locais desta integração

O build DEV com a flag habilitada, TypeScript e lint passaram. Os testes de
cliente e API verificam flags, autenticação, escopo e recusa com RLS inativa.
Também foi executado um PostgreSQL sintético isolado com duas empresas. O Caddy
foi validado e seu ensaio focado (`ANJOLAV_CADDY_SUPPLIER_ONLY=1`) confirmou
TLS local, bloqueios de rede e encaminhamento da nova rota. O ensaio geral do
Caddy permanece com falha anterior: `POST /v1/pdv/payments/list` recebe 404
onde o roteiro espera 200. Ele não foi corrigido nesta entrega.
