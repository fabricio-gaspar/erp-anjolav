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
mascarados. A prevenção entre áreas da empresa fica no índice de documento e no
gatilho de nome e telefone. A busca de candidatos usa normalização e limita
51 linhas antes de recusar uma revisão extensa.

No laboratório local, o frontend exige `VITE_APP_ENV=development`,
`VITE_DEV_AUTH_PROVIDER=core`, `VITE_DEV_LEGACY_AUTH=core` e
`VITE_DEV_CUSTOMER_WRITE=core`, com Vite e API no mesmo hostname loopback; as
flags adicionais estão desligadas por padrão. A API exige
`ANJOLAV_CUSTOMER_DETAILS_ENABLED=true` para o diretório e
`ANJOLAV_CUSTOMER_WRITE_ENABLED=true` para os endpoints de edição. A API exige
nome de banco `anjolav_acl_clone_<sufixo>` e a instalação SQL específica de
clientes. O backend verifica a assinatura do esquema e aplica a autorização a
cada operação. A instalação e o teste HTTP estão descritos em
[Cadastro e edição de clientes no PostgreSQL DEV](CLIENTES-ESCRITA-DEV.md).
