# Gestão própria de funcionários — DEV

Implementação parcial, desativada por padrão e não testada nem implantada. O endpoint `POST /v1/employees/manage` usa Bearer da autenticação própria e `{tenantId, action, ...}`; não chama Edge Functions nem chaves de serviço. A flag `ANJOLAV_EMPLOYEE_MANAGE_ENABLED=true` só é aceita com `ANJOLAV_APP_ENV=development`. A tela própria `/dev/funcionarios` exige também `VITE_DEV_EMPLOYEE_MANAGE=core` e o modo de autenticação próprio DEV.

Ações:

- `health`: confirma disponibilidade somente após autenticação e autorização administrativa.
- `search`: `{tenantId, action:"search", term}`, nome com 2 a 80 caracteres, até 30 resultados; `hasMore` indica que a pesquisa deve ser refinada.
- `get`: `{tenantId, action:"get", employeeId}`.
- `update`: `{tenantId, action:"update", employeeId, expected, ...campos}`. Campos admitidos: `departamento`, `data_admissao`, `carga_horaria` e `dias_trabalhados`. `expected` deve ter exatamente os mesmos campos, com os valores lidos anteriormente. A alteração é condicional aos valores originais; divergência produz `409 employee_changed`.

As respostas usam o envelope `{data: ...}` da API própria e retornam apenas campos parciais, com `partial:true`. Não é substituição de contrato direta para os hooks oficiais. A tela informa o escopo limitado e volta a exigir pesquisa quando o resultado da atualização é desconhecido.

Cada transação autentica e valida a sessão própria, role `anjolav_api`, banco DEV/clone nomeado, RLS ativa em `funcionarios`, conta/funcionário ativo, tenant, membro administrador e regra de MFA. As funções de contexto verificam owner e hashes usados pelo laboratório existente. O filtro de administrador e tenant é repetido na própria consulta/alteração. A atualização é recusada se houver trigger de usuário ou regra UPDATE habilitada e não inventariada. Isso pode bloquear uma instalação legítima: não desabilitar triggers ou RLS para contornar. A proteção depende também de não haver DDL privilegiado concorrente no clone.

Nenhum GRANT, policy ou alteração de banco foi aplicado. A implantação DEV exige revisar policies, owners, definições e dependências transitivas das funções de contexto e os privilégios efetivos da role. Em particular, o laboratório precisará avaliar EXECUTE de `private.is_tenant_admin_member(uuid)` e `private.admin_mfa_satisfied(uuid)`, além das funções de contexto já necessárias; SELECT nas colunas explicitamente usadas de `funcionarios` e UPDATE somente nas quatro colunas permitidas e em `updated_at`, mantido pela API. Não conceder UPDATE de tabela inteira. A checagem de RLS ativa não demonstra a correção das policies. O log operacional após commit contém somente IDs e nomes dos campos, e não constitui auditoria transacional durável.

Não implementado: criar/ativar/desativar/arquivar funcionário, alterar login/email/senha, cargo, perfil, funções, áreas, vínculos, motorista, foto ou ficha pessoal/financeira. Essas ações retornam `501 employee_action_unavailable` após autorização e não fazem fallback Supabase. Elas exigem reconciliação de contas próprias, sessão, último administrador, multiempresa, concorrência, triggers e auditoria. Os campos suportados também não são prova de paridade com o fluxo legado. Valores antigos não compatíveis com as validações podem exigir correção antes de edição.

Antes de habilitar, fazer revisão e validação integrada em DEV isolado, com dados fictícios, incluindo sessão revogada, MFA, admin de outra empresa, permissão revogada durante a operação, comparação concorrente, RLS/policies e triggers/regras. Nenhum teste foi executado nesta rodada.
