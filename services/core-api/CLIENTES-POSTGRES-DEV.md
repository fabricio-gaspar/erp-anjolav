# Leitura de cliente e endereços no DEV próprio

As rotas `POST /v1/customers/get` e `POST /v1/customers/addresses` recebem
`tenantId`, `area` e `customerId`, além da sessão Bearer; a busca no diretório
usa `POST /v1/customers/directory/search` e recebe `term` no lugar de `customerId`.
As três exigem o módulo `clientes`, independentemente da permissão mais ampla
de busca usada no PDV. São limitadas às
operações residencial e industrial e usam a mesma transação autenticada da API.
Elas só são criadas com `ANJOLAV_CUSTOMER_DETAILS_ENABLED=true`; a flag é
desligada por padrão e recusada em produção.

As consultas exigem o papel restrito, RLS ativa, sessão, empresa, módulo e
área, e repetem os filtros de empresa e classificação. Endereços retornam no
máximo 100 registros, com `hasMore` para sinalizar truncamento; ainda não há
paginação, cadastro, alteração ou exclusão. A tela DEV pode utilizar a busca
quando `VITE_DEV_CUSTOMERS=core`, ainda sem edição ou uso das rotas de detalhe.
Não conceda permissões adicionais nem habilite a flag sem revisar as
policies, as funções de contexto e os grants específicos de cada coluna.

O índice existente em `enderecos_clientes(tenant_id, cliente_id, ...)` atende
o filtro principal. Ainda é necessário verificar o plano no banco DEV e validar
cliente e endereço de outra empresa, área sem permissão e conta desativada.
Este incremento é apenas preparação e não foi implantado ou homologado.
