# Leitura privada: ensaio futuro em PostgreSQL isolado

A etapa `04-lock-anexos-dev.sql` é rascunho não aplicado e não testado; não é migration automática. Exige as etapas 01, 02 e 03, banco `anjolav_acl_clone_*` e marcador de sessão. Papéis são globais ao cluster: use um cluster PostgreSQL 17 descartável e isolado, nunca VPS ou MAIN. Nome e marcador não provam isolamento.

A função `private.anjolav_lock_authorized_file` autentica o actor no contexto da transação, usa RLS e as funções de autorização da etapa 03 e mantém a linha `storage.objects` em `FOR SHARE`. Seu owner é um papel sem login, sem membros, sem superusuário e sem `BYPASSRLS`; recebe `SELECT` apenas nas colunas necessárias e `UPDATE(id)` para o bloqueio, com policy restritiva que impede atualização real. A API recebe `EXECUTE`, não `UPDATE` na tabela. As definições restauradas das funções de autorização, seus owners, ACLs e policies continuam sendo pré-condições que precisam ser validadas.

A API continua desabilitada por padrão (`ANJOLAV_PRIVATE_FILES_ENABLED=false`). Para cada leitura habilitada, o serviço usa a mesma transação para a função e a leitura física; exige que ID, tenant, bucket, caminho, versão não vazia e tamanho da linha coincidam com o catálogo confiável versão 2. Em seguida confere tamanho e SHA-256 dos bytes antes de responder. Catálogo ausente, versão nula/vazia ou divergente, alteração dos bytes e falhas de autorização bloqueiam a leitura. `{ readOnly: true }` é preservado e não configura a transação SQL como `READ ONLY`.

## Ensaio após revisão, usando somente dados fictícios

1. Crie **um cluster inteiro descartável**, restaure a cópia destinada ao ensaio e revise/aplique na ordem as etapas 01, 02 e 03 com o operador adequado, conforme `README.md`. Prepare contas e empresas fictícias, uma linha de `storage.objects` com `version` não vazia e os bytes correspondentes. Confirme que as dependências e as 177 funções restauradas correspondem aos fingerprints esperados.
2. Na mesma sessão `psql` e somente no clone já preparado, execute a etapa 04. Por exemplo, após configurar `PGHOST` como socket Unix local, `PGPORT` e `PGUSER` do administrador do cluster descartável:

   ```sh
   psql -X -v ON_ERROR_STOP=1 -d anjolav_acl_clone_exemplo \
     -c "SET anjolav.acl_clone_guard = 'CLONE_ISOLADO_SEM_PRODUCAO'" \
     -f scripts/postgres/acl-lab/04-lock-anexos-dev.sql
   ```

   Se o preflight falhar, investigue a divergência; não remova as travas automaticamente. A etapa cria papel global, grants, policies e função numa única transação.
3. Gere manifesto **versão 2** confiável e provisione os arquivos com `scripts/postgres/provision-private-files.mjs --apply`, depois confira com `--verify` conforme `../manifesto-dev/LEIA-ME.md`. A cópia do banco deve corresponder ao snapshot; o papel que converte o inventário precisa de visibilidade integral isolada, diferente do papel da API.
4. Configure API local com os segredos e banco do clone, arquivos de teste privados de propriedade do UID da API e montagem somente leitura. Defina `ANJOLAV_PRIVATE_FILES_DIR`, `ANJOLAV_PRIVATE_FILES_MANIFEST` (arquivo versão 2 privado e confiável) e somente então `ANJOLAV_PRIVATE_FILES_ENABLED=true`. O Compose de DEV aceita `ANJOLAV_DEV_PRIVATE_FILES_DIR` e `ANJOLAV_DEV_PRIVATE_FILES_MANIFEST`. A variável de ambiente não prova que o alvo é isolado. A API carrega o catálogo uma vez na inicialização; para outro manifesto, reinicie a API isolada.
5. Com sessão fictícia real, chame `POST /v1/files/read` com Bearer e JSON `{"bucket":"order-attachments","path":"<caminho fictício>"}`: deve retornar os bytes esperados. Repita com tenant/área não autorizada, actor ou caminho trocado, sessão revogada, versão diferente/nula, tamanho alterado, arquivo com hash incorreto e arquivo ausente: nenhum byte privado deve ser retornado. Com duas sessões, mantenha o lock em aberto e confirme que a alteração da linha aguarda/falha no timeout; confirme também que o papel da API não consegue atualizar `storage.objects`.

## Limites de segurança

O manifesto deve ser proveniente de exportação confiável e mantido imutável, em diretório controlado e montagem somente leitura, de propriedade do UID da API e modo privado. O hash não autentica um manifesto adulterado. O catálogo é uma fotografia de inicialização: não captura atualizações posteriores do catálogo; o banco e o conteúdo devem vir do mesmo snapshot. A versão no banco precisa ser não vazia e mudar em toda alteração de conteúdo. Se uma origem reutilizar uma versão para bytes diferentes sem atualizar o manifesto/arquivo local, essa alteração não é detectável por estes dados. A API detecta, porém, alteração de versão/tamanho da linha e divergência dos bytes locais frente ao catálogo.

A montagem e o bloqueio não defendem contra administrador do host, pais de diretório hostis, escritores externos que modifiquem dados durante o processo ou revogação instantânea de permissões em outras tabelas. O lock perdura até o fim da leitura física, podendo bloquear escritores; o timeout SQL não limita a duração do acesso físico. A interface HTTP usa octet-stream e o frontend ainda não foi integrado. Nenhuma validação funcional foi executada nesta rodada.
