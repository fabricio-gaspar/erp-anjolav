# Validação isolada da API de autenticação — 01/12/2026

Foi criado um contêiner PostgreSQL 17 descartável, sem rede, apenas com esquema
e registros fictícios. O esquema sintético de 28/11 recebeu as migrations do
repositório e três definições faltantes conferidas na origem. Nenhum registro
de cliente foi carregado no banco modelo. As 177 funções privilegiadas foram
isoladas e as regras candidatas de contexto e busca foram aplicadas somente nele.

O ensaio agregado `e2e-auth-diretorio-clientes.mjs`, com catálogo habilitado,
passou: autenticação bcrypt e conversão para scrypt, sessão, busca e diretório,
catálogo e isolamento por empresa e área foram exercitados sobre a API e RLS.
As quatro tentativas anteriores falharam: dependência de laboratório ausente;
caminho de socket simbólico; resolução incorreta da dependência da fixture; e
migration `20261130183000` ausente na preparação do laboratório. A correção da
resolução de dependência está na fixture. A quinta execução passou.

O teste usa usuários e dados fictícios, e desativa gatilhos durante a preparação
da fixture. Não homologa gravação de clientes, ROL, faturamento, anexos, MFA,
interface no navegador, implantação HTTPS ou o banco DEV persistente. O sucesso
não autoriza a promoção para MAIN. O teste também não substitui a comparação e
sincronização final dos dados e arquivos com a origem ativa.
