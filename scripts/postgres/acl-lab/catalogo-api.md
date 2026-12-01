# Leitura de catálogo: proposta para clone isolado

A API lê `public.produtos`, tabela que o ERP usa como catálogo conjunto de produtos e serviços. Não há discriminador produto/serviço no contrato encontrado: a rota de serviços retorna itens ativos do mesmo catálogo, não uma classificação independente. Preços especiais por cliente e `produto_operacoes` não estão incluídos; suas autorizações e semântica exigem reconciliação separada.

As rotas são desabilitadas por padrão (`ANJOLAV_CATALOG_READ_ENABLED=false`) e não podem ser habilitadas com `ANJOLAV_APP_ENV=production`. Somente habilite em ambiente descartável após auditar a restauração; o valor da variável não prova que banco ou host são DEV. A API não cria grants nem altera RLS.

Todas as rotas usam `POST`, Bearer e JSON, com `tenantId` e `area` (`industrial`, `residencial` ou `central`). Exigem ator autenticado, empresa ativa igual à solicitada, permissão do módulo `produtos`, acesso à área e RLS efetivamente ativa em `public.produtos`; as condições são repetidas na consulta dos dados. As áreas industrial e residencial retornam, respectivamente, `ID1`/`ambos` e `ID2`/`ambos`; central também admite `ID1`, `ID2`, `ambos` e `null`. Valores de unidade desconhecidos são omitidos. A RLS pode restringir ainda mais o resultado.

- `/v1/catalog/products/search`: `term` opcional, `status` opcional (`all`, `active`, `inactive`), `category`, `businessUnit`, `letter`, `page` e `pageSize` opcionais. Retorna `items`, `total`, `page`, `pageSize` e `hasMore`.
- `/v1/catalog/services/search`: mesmos parâmetros exceto `status`; retorna apenas itens com `status = 'ativo'`, com campos reduzidos.
- `/v1/catalog/products/get`: recebe `productId`; devolve um item visível ou 404.

A busca usa correspondência literal no nome ou código, até 80 caracteres, sem curingas SQL interpretados. `category` é exata ou `all` para todas, `businessUnit` aceita `all`, `ID1`, `ID2` ou `ambos`, e `letter` aceita `TODOS` ou A–Z. Paginação é limitada a 100 itens por página e página 400. O total é calculado na consulta da página; quando a página está vazia, uma segunda consulta pode observar alterações concorrentes. Não há snapshot entre chamadas. `preco` é decimal serializado como texto para evitar arredondamento silencioso. Os contratos ainda exigem adaptação do frontend e não incluem preços personalizados.

Antes de habilitar em clone, rode **somente depois de autorização operacional** `05-inventario-catalogo.sql` no cluster isolado e compare a RLS, os grants de colunas e as funções de autorização com a origem aprovada. O SQL é read-only e não corrige grants. Se faltarem permissões, a API falhará com 503; se a RLS negar todas as linhas, a lista pode ser vazia. Não conceda SELECT amplo ou crie policy permissiva para contornar o bloqueio. A auditoria anterior registrou que a restauração perdeu ACLs e mudou owners SECURITY DEFINER; essas dependências devem ser reconciliadas antes de uso.

Após revisão, o ensaio deve cobrir login real, sessão expirada/revogada, empresas e áreas diferentes, acesso sem módulo, RLS ausente ou ignorada, política negando linhas, status e unidades, limites/paginação e detalhes inexistentes. O cliente da aplicação ainda não usa essas rotas. Nenhum teste foi executado nesta rodada e nenhum banco, serviço ou ambiente remoto foi alterado.
