# Cadastro e edição de clientes no CORE DEV HTTPS

Implementação preparada no checkout: nenhum servidor, banco, flag, release ou
permissão foi alterado por esta entrega. Os formulários existentes de dados e
endereços operam com a sessão CORE, na área doméstica ou industrial; a pesquisa
usa o diretório CORE de clientes ativos. O tenant vem da sessão autenticada e a
API revalida ator, tenant, módulo `clientes`, área, RLS, role e assinatura do
esquema. Nenhuma operação deve retornar ao Supabase se a API falhar.

O frontend é um opt-in de build: `VITE_DEV_CUSTOMERS=core` e
`VITE_DEV_CUSTOMER_WRITE=core`, com `VITE_APP_ENV=development`,
`VITE_DEV_AUTH_PROVIDER=core`, e as origens do frontend e API iguais a
`https://dev.anjolav.wfdigital.com.br`. O Dockerfile DEV aceita essas flags;
o padrão mantém a consulta sem edição. A ponte Vite local existente continua
independente. Build de produção, outras origens HTTPS e HTTP remoto não ativam
esta integração. O Caddy candidato já encaminha os cinco endpoints de escrita e
edição ao socket; a implantação não é parte desta entrega.

Para disponibilizar em outro momento, é necessária API DEV com
`ANJOLAV_CUSTOMER_WRITE_ENABLED=true`, diretório de clientes habilitado e as
ACLs/policies e assinatura do banco validadas no clone isolado. A API permanece
bloqueada se o nome do banco, role, RLS, dependências verificadas ou assinatura
não atenderem seus guardas. O nome do banco sozinho não prova isolamento. O
roteiro `scripts/postgres/acl-lab/e2e-clientes-escrita-dev.mjs` requer um clone
independentemente identificado e dados fictícios; ele não foi executado aqui.

O escopo compreende identificação, revisão de duplicidades e criação/edição de
endereços. Exclusão, arquivamento, configurações de pagamento, preços, contratos
e agenda do cliente não foram migrados. Busca de CEP/CNPJ e mapa no formulário
CORE permanecem desabilitados; a lista exige pesquisa e exibe clientes ativos.
A navegação administrativa central completa e cadastro a partir do balcão PDV
não fazem parte desta integração. Mudanças em cliente e endereço são transações
separadas, portanto uma falha ao salvar o endereço não desfaz o cliente.

Validação local: `npm run typecheck`, `npm test`, build DEV com as flags acima e
`node scripts/validate-customer-ui.mjs` após o build. O teste de navegador
intercepta todas as requisições, usa dados e respostas fictícias e não verifica o
PostgreSQL, o Caddy ou a API implantada. Antes de ativar o recurso, homologue o
fluxo ponta a ponta e os casos de negação, MFA, concorrência e rollback de dados
em clone descartável e valide a configuração HTTPS/VPN efetiva separadamente.
