# DEV próprio na VPS — estado de migração

O procedimento `deploy-dev-privado.sh` registra o provisionamento específico
de um banco e uma API em rede Docker interna, sem portas públicas. O snapshot
referenciado é datado; não representa alterações posteriores no Supabase.
O arquivo é preventivamente não repetível: recusa diretório ou nomes existentes.
Credenciais são geradas no servidor, em diretório privado, e não estão no Git.

A API permanece privada, com leitura de catálogo e anexos habilitada. Oito
contas com credenciais elegíveis da cópia foram importadas; as demais continuam
pendentes de ativação. Um ensaio isolado com dados fictícios validou o login
bcrypt, a conversão para scrypt e a busca com isolamento por empresa. Isso não
comprova o acesso dos usuários reais nem homologa o ERP ou seus fluxos de
gravação. Os quatro arquivos do bucket público foram conferidos e preparados,
mas ainda não estão publicados. Não usar como produção nem desativar a origem.

Em 30/11/2026, as contagens e um resumo das linhas completas de clientes,
produtos, endereços e ordens conferiram entre a origem e a cópia DEV. A
comparação cobre somente essas quatro tabelas naquele instante; não substitui
o backup e a sincronização final de todas as tabelas e arquivos na virada.

`backup-dev-proprio` registra o backup local diário do banco, roles sem senhas
e os arquivos privados e públicos já importados. A restauração do dump com owners e ACL foi
ensaiada em laboratório cujos roles correspondentes já estavam presentes;
os arquivos e o manifesto foram comparados. Isso não testa restauração em
outro servidor, não copia as credenciais nem mantém cópia fora da VPS. Antes
de uso real, planejar retenção, cópia externa, recuperação das credenciais e
consistência entre banco e arquivos durante gravações.
