# DEV próprio na VPS — estado de migração

O procedimento `deploy-dev-privado.sh` registra o provisionamento específico
de um banco e uma API em rede Docker interna, sem portas públicas. O snapshot
referenciado é datado; não representa alterações posteriores no Supabase.
O arquivo é preventivamente não repetível: recusa diretório ou nomes existentes.
Credenciais são geradas no servidor, em diretório privado, e não estão no Git.

A API respondeu a `/readyz`, mas catálogo e arquivos continuam desativados.
Usuários importados precisam de ativação; o ERP e os fluxos de gravação não
estão homologados. Não usar como produção nem desativar a origem.

`backup-dev-proprio` registra o backup local diário do banco, roles sem senhas
e os arquivos já importados. A restauração do dump com owners e ACL foi
ensaiada em laboratório cujos roles correspondentes já estavam presentes;
os arquivos e o manifesto foram comparados. Isso não testa restauração em
outro servidor, não copia as credenciais nem mantém cópia fora da VPS. Antes
de uso real, planejar retenção, cópia externa, recuperação das credenciais e
consistência entre banco e arquivos durante gravações.
