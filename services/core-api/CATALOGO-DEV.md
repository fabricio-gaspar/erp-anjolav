# Catálogo próprio: estado da preparação DEV

Base: `4ef3ed9c423a8d864636a6577575a817a732c69a`. Trabalho local, não implantado. A consulta da tela de catálogo usa `/v1/catalog/products/search` com sessão CORE, empresa e área, filtros e paginação. O modo local exige `VITE_DEV_LEGACY_AUTH=core`, `VITE_DEV_CATALOG=core` e `ANJOLAV_CATALOG_READ_ENABLED=true`; a origem CORE e o banco devem ser isolados e configurados conforme as regras já existentes. O frontend não retorna ao Supabase quando a consulta própria falha. A resposta numérica do PostgreSQL é validada e convertida para uso na tela. A API de leitura exige papel `anjolav_api`, RLS ativa, identidade, empresa, módulo e área; a consulta repete os filtros de segurança.

**Escritas não estão prontas.** A tela desabilita cadastro, edição, duplicação, arquivamento, reativação e reajuste enquanto usa CORE. As rotas de escrita e a validação de entrada são apenas preparação: a flag `ANJOLAV_CATALOG_WRITE_ENABLED` é falsa por padrão e recusada fora de `development`; adicionalmente, `CATALOG_SECURITY_REVIEWED` permanece `false` e impede qualquer autenticação ou escrita mesmo com a flag ativa. Nenhum grant, policy, trigger ou função foi instalado neste trabalho. Não há rota de reajuste em massa.

Antes de liberar escrita é necessário:

1. Inventariar e comparar no clone descartável as permissões e policies de `public.produtos`, com atenção a empresa, área, módulos e autorização de escrita, e examinar todos os triggers e dependências, especialmente `private.assign_product_code()` e seu contador (SECURITY DEFINER e proprietário restaurado). Conferir o isolamento efetivo das áreas compartilhadas e o tratamento de concorrência e código duplicado.
2. Projetar e testar privilégios mínimos por coluna e RLS para a API, incluindo uma verificação de prontidão verificável por definição, proprietário e dependências. Não criar uma função de prontidão que simplesmente retorne verdadeiro. Revisar e substituir o bloqueio fixo apenas depois da auditoria.
3. Exercitar API e UI com PostgreSQL local descartável, sessões reais fictícias e testes positivos e negativos para outras empresas, áreas, módulos, RLS, corrida de códigos e rollback, inclusive geração automática e gravações com falha.
4. Implementar e testar o reajuste transacional com autorização adequada e auditar preço especial e `produto_operacoes` separadamente. Outras telas e recursos podem continuar dependentes do Supabase.
5. Validar o fluxo no navegador e a forma de habilitação no frontend DEV; a ponte de autenticação legada usada aqui é deliberadamente restrita ao servidor Vite local e não habilita o build HTTPS remoto. Não promover ou instalar em ambientes reais sem reconciliação e homologação.

Os testes unitários simulam contratos e segurança; não substituem um ensaio com PostgreSQL e RLS reais. Nenhuma conexão com VPS, banco MAIN ou dados reais foi realizada.
