# Backup do AnjoLav ERP

O configurador para macOS faz a primeira cópia do PostgreSQL e do conteúdo dos arquivos do Storage. A rotina grava um único snapshot criptografado com restic. No fim, o configurador oferece a agenda diária às 02h no horário local. O Mac precisa estar ligado, com a sessão do usuário disponível, acesso à internet, destino montado e cliente PostgreSQL compatível ou Docker em execução.

## Ativar a produção

1. Separe a conexão PostgreSQL direta ou em modo de sessão do projeto AnjoLav, com acesso de leitura para exportar o banco inteiro. Separe também uma credencial de servidor com permissão para baixar todos os objetos do Storage.
2. Escolha um diretório novo em um volume privado ou um repositório restic existente. Guarde uma cópia da senha de criptografia em seu cofre. A perda do disco do Mac afeta cópias mantidas exclusivamente nele.
3. Abra **Configurar backup.command** no Mac e preencha os dados no Terminal. O instalador precisa do executável restic no PATH ou ao lado do configurador. As senhas ficam em `~/Library/Application Support/AnjoLav Backup/credenciais.json` com acesso exclusivo do usuário. Proteja essa conta e o disco.
4. Após o primeiro snapshot e a checagem do repositório, responda à pergunta sobre a agenda. Os registros de execução, erros e data da última cópia bem-sucedida ficam na mesma pasta de suporte. Todas as cópias são preservadas até que haja uma política explícita de retenção.

Para repetir uma captura, use `python3 producao.py executar`. Se a primeira execução falhar, corrija os parâmetros no perfil privado e abra o configurador novamente. Se arquivos mudarem durante a captura, a operação falha e pode ser repetida.

## Ensaiar a recuperação

Use a instância Supabase isolada de QA do projeto (PostgreSQL em `supabase_db_anjolav-qa-1128` e Storage em `127.0.0.1:55321`). O destino precisa das extensões e papéis PostgreSQL compatíveis com a origem. Mantenha o volume temporário de recuperação privado e criptografado.

Disponibilize `ANJOLAV_HML_SERVICE_KEY` do Storage local e as variáveis restic `RESTIC_REPOSITORY` e `RESTIC_PASSWORD_FILE` ou `RESTIC_PASSWORD` no ambiente privado. Rode `restic snapshots` e `python3 verify.py ID_DO_SNAPSHOT`. O verificador cria uma base temporária, restaura o dump inteiro, compara contagens de usuários, clientes, ROLs, itens, faturas, recebimentos e objetos. Ele cria buckets privados temporários, grava e baixa cada arquivo e compara seu SHA-256 com o manifesto antes de limpar o ensaio.

O campo `origem` do resultado identifica o ambiente recuperado. Uma recuperação de produção deve indicar `https://uomhckyqghkcnctbdwvp.supabase.co`. O snapshot cobre o banco e os arquivos. Configurações externas do provedor, senhas de papéis, código das funções e segredos de implantação exigem inventário próprio.
