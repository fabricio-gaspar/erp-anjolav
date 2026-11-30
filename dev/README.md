# Diagnóstico local da API própria

Esta página é uma entrada separada para desenvolvimento local. Não altera o login,
PDV ou clientes usados pelo ERP e não é incluída no build normal. Ela só inicia
no servidor Vite de desenvolvimento, acessado por `localhost`, `127.0.0.1` ou
`[::1]`. A API configurada também deve usar exatamente o mesmo hostname local.

## Preparação de DEV

1. Use uma API e banco DEV isolados, com dados e contas fictícios. A API precisa
   das migrations e dos grants mínimos de autenticação e clientes, com RLS ativa.
   A página não verifica se um proxy local aponta para DEV: confirme o destino.
2. Configure o ambiente de frontend de desenvolvimento conforme `.env.example`.
   Adicione `VITE_CORE_API_DEV_ORIGIN` à configuração local, por exemplo
   `http://127.0.0.1:18080`. A origem não aceita caminho, credenciais ou query.
   Não use credenciais de produção ou valores secretos em variáveis `VITE_`.
3. Configure a origem exata do Vite no `CORS_ORIGINS` da API DEV. Para HTTP
   exclusivamente local, a configuração de cookie precisa ser compatível com
   HTTP; para HTTPS, use certificado e configuração de cookie apropriados. O
   cookie de refresh é `SameSite=Strict`, por isso use o mesmo hostname local.
4. Inicie a API DEV separadamente e o Vite com `npm run dev -- --host 127.0.0.1`.
   Abra `http://127.0.0.1:8080/dev/core-api.html` no navegador. Ajuste porta e
   origem apenas para os valores locais efetivamente configurados.

O diagnóstico oferece login, desafio e cadastro MFA, renovação manual, contexto,
logout e pesquisa. O token de acesso e o desafio ficam em memória; a senha e o
código são limpos após uso. A chave MFA é exibida somente durante o cadastro.
A página não ativa contas: prepare uma conta fictícia já ativada em DEV.

Mantenha uma única aba aberta: o cliente serializa renovação apenas na própria
instância, enquanto o cookie de refresh é compartilhado entre abas. Erros de rede
podem deixar a situação do cookie incerta; não há repetição automática. A tela é
um diagnóstico, não uma integração de autenticação com o restante do ERP.

Antes de ampliar o uso, valide login e MFA, refresh e logout, pesquisa permitida,
negação entre empresas e áreas, expiração/revogação, CORS e cookies. A operação de
DEV deve ser conduzida separadamente por quem administra o ambiente.
