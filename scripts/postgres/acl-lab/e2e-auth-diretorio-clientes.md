# Ensaio isolado: acesso ao diretório de clientes

Este cenário usa o mesmo cluster PostgreSQL 17 descartável, socket Unix privado,
papéis, template sanitizado e variáveis documentados em
`e2e-auth-clientes-catalogo.md`. Execute apenas em laboratório sem rede e sem
dados reais; o ensaio cria e remove seu próprio banco temporário.

Com `ANJOLAV_E2E_CATALOG=true`, o cenário cobre login bcrypt com conversão para
scrypt, renovação e revogação de sessão, busca de balcão, catálogo e diretório.
O operador que tem acesso ao caixa, mas não ao módulo `clientes`, pode buscar
no balcão e recebe 403 ao acessar o diretório administrativo. Também são
verificados isolamento por empresa e área. A fixture desativa triggers durante
sua própria preparação; portanto, o ensaio não valida escritas nem triggers.

Em 30/11/2026, este cenário passou em cluster descartável na VPS. Ele não
homologa o frontend no navegador, o acesso de usuários reais ou o ERP completo.
