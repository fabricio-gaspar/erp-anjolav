# Agenda operacional: alterações preparadas para DEV

O checkout prepara `POST /v1/agenda/appointments/change`, com Bearer da API própria. O corpo contém `tenantId`, `area`, `id`, `revision` (o `updated_at` textual devolvido pela consulta) e uma das ações:

- `reschedule`: `data: { date: "AAAA-MM-DD", time: "HH:MM" | null }`;
- `observe`: `data: { notes: string }` (até 4.000 caracteres; vazio limpa);
- `cancel`: `data: { reason: string }` (opcional como string vazia, até 1.000 caracteres). O motivo é anexado às observações como no fluxo legado.

Cada comando valida formato, sessão, empresa ativa, módulo Agenda, área, cliente acessível e RLS, dentro da transação da autenticação. A cláusula da alteração restringe novamente empresa, ator, módulo, área operacional e área do cliente. Apenas registros não cancelados e não realizados podem mudar. A revisão obtida na consulta precisa continuar igual: se não corresponder, ou se o registro estiver inacessível ou terminal, a resposta é 409 genérica. A atualização usa SQL parametrizado e colunas específicas da operação. O cliente não repete comandos automaticamente; se a resposta for perdida, atualizar a consulta antes de tentar novamente.

O servidor exige `ANJOLAV_APP_ENV=development`, `ANJOLAV_AGENDA_READ_ENABLED=true` e `ANJOLAV_AGENDA_WRITE_ENABLED=true`; a última é `false` por padrão. O frontend exige modo development, autenticação CORE, `VITE_DEV_AGENDA=core` e `VITE_DEV_AGENDA_WRITE=core`; as opções do Dockerfile são vazias por padrão. As flags são independentes. O banco também deve ter nome `anjolav_acl_clone_*`; um nome não prova isolamento. Nenhuma flag foi ativada em servidor.

A API exige ainda que a função `private.agenda_write_ready_dev()` exista e retorne `true`. **Ela não é criada neste incremento**, assim a escrita permanece indisponível mesmo que as flags sejam ligadas. Não criar um marcador que retorne `true` incondicionalmente: sua definição, proprietário, privilégios, dependências e controles devem ser parte da auditoria de segurança em clone comprovadamente isolado. A existência da função, a flag e `row_security_active` não provam a correção das políticas.

Antes de habilitar, auditar e testar com duas empresas e áreas, identidades positivas e negativas, RLS de SELECT/UPDATE, privilégios mínimos por coluna, funções de contexto, `WITH CHECK`, clientes, unidades, regras legadas, triggers e seus efeitos, além de corrida com duas sessões e rollback. Confirmar o tipo e a precisão de `updated_at`, configuração de data/fuso nas conexões, alteração automática de revisão e se a limitação de observações coincide com o esquema. Revisar se o módulo Agenda sozinho representa a permissão de escrita legada. Os testes presentes simulam o banco e não demonstram o comportamento real do PostgreSQL, das policies ou dos triggers. Nenhum grant, policy ou migração foi aplicado.

Criação (incluindo idempotência e recorrência), atribuição de motorista, confirmação de retirada (com efeitos sobre produção/ROL), conclusão de entrega, rotas e eventos da agenda central continuam pendentes de revisão e implementação. A tela DEV apresenta somente as três operações acima, quando sua flag estiver ligada. A implementação não é liberação para produção.
