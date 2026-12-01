# Clientes no ERP com API própria: DEV local

A integração usa as rotas e os formulários de dados básicos e endereços do ERP,
a sessão real do `AuthContext` e a API própria. O `ProtectedRoute` libera somente
as rotas de clientes domésticos/industriais após consultar, pela API, o acesso à
empresa, módulo e área; cada operação revalida esses limites no servidor. Os
demais módulos legados continuam bloqueados. Na modalidade core, a pesquisa de
CNPJ/CEP externa, o mapa e a exclusão de endereço ficam indisponíveis. Não há
fallback para o Supabase nem uso de cache persistente de identidade.

A listagem usa o endpoint já existente de diretório; detalhes, endereços e a
revisão de duplicidade usam SELECT direto com a role restrita e RLS. A revisão
retorna apenas candidatos da empresa e área visíveis, com dados de contato
mascarados; não chama `consultar_clientes_similares` nem a função de policy em
quarentena diretamente. Ela não substitui a integridade global de duplicidades
entre áreas nem o controle concorrente no banco. A busca de candidatos usa
normalização e limita 51 linhas antes de recusar uma revisão extensa.

Para um futuro laboratório, frontend exige `VITE_APP_ENV=development`,
`VITE_DEV_AUTH_PROVIDER=core`, `VITE_DEV_LEGACY_AUTH=core` e
`VITE_DEV_CUSTOMER_WRITE=core`, com Vite e API no mesmo hostname loopback; as
flags adicionais estão desligadas por padrão. A API exige
`ANJOLAV_CUSTOMER_DETAILS_ENABLED=true` para o diretório e
`ANJOLAV_CUSTOMER_WRITE_ENABLED=true` para os endpoints de edição. A API exige
nome de banco `anjolav_acl_clone_<sufixo>`; isso não prova isolamento físico.
O backend aceita este último apenas em development e, neste incremento, as gravações
continuam bloqueadas pelo guard de auditoria dos gatilhos. A autorização é
sempre verificada no servidor; a flag de UI não concede acesso a empresa ou área.
Não aplique esse exemplo em dados reais ou MAIN.

A evidência do DEV informa que a role ainda não tem SELECT de todas as colunas
necessárias de clientes e nenhum SELECT de endereços. A policy de endereços
usa `private.can_access_client(uuid)` em quarentena; portanto essa leitura ainda
falhará até existir uma policy/helper seguro, revisado, com grants específicos.
Não conceda EXECUTE à função em quarentena apenas para contornar o erro. O
inventário e a proposta de helper invoker estão em
`scripts/postgres/acl-lab/customer-write-candidate/README.md`; sua equivalência
e ausência de recursão não foram validadas no clone. Nome do banco e marker não
provam isolamento físico.

A gravação de clientes e endereços não pode ser declarada pronta: existem sete
triggers no banco, incluindo quatro SECURITY DEFINER em quarentena. Faltam
revisar corpos, owners, ACLs, policies, triggers indiretos e suas dependências;
comprovar duplicidade entre áreas, unicidade de endereço principal, concorrência,
confidencialidade e idempotência; preparar privilégios de coluna mínimos;
validar em cluster isolado com fixtures e rollback. A UI não pode transformar
falha de revisão em autorização nem repetir gravação automaticamente depois de
resposta incerta. Não modifique o booleano de auditoria apenas para fazer a
interface passar.

A revisão desta entrega foi estática: nenhum teste foi executado, nem houve
acesso a banco real, VPS, publicação ou alterações em MAIN.
