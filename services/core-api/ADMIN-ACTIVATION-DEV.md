# Links administrativos de ativação: backend DEV

Preparado em checkout separado sobre `db4fa73` e a cópia das alterações
integradas da API/frontend, incluindo bcrypt. Não foi executado ou aplicado.
O acesso fica desabilitado por padrão (`ANJOLAV_ADMIN_ACTIVATION_ENABLED=false`)
e é recusado em produção mesmo se explicitamente habilitado. Não há SMTP.

## Contrato

`POST /v1/admin/activation-links` exige Bearer de administrador autenticado e
JSON com exatamente `tenantId` e `targetUserId` (UUIDs). A empresa deve ser a
empresa ativa do ator; ele precisa ser membro administrador ou proprietário,
cumprindo também a política de MFA configurada para administradores. A conta
alvo precisa estar ativa, pendente de ativação, sem hash de senha, sem data de
senha anterior, sem sessão ainda ativa e sem fator MFA próprio ativo. Também precisa ter exatamente um
vínculo e um funcionário, ambos ativos e pertencentes à empresa solicitada.
Contas com vínculo ou funcionário em outra empresa são recusadas, inclusive se
o outro vínculo estiver inativo: a conta de autenticação é global.
Na cópia local de `auth.users`, a linha correspondente também deve existir e
não ter hash legado nem indicação SSO; identidades de provedor externo e fatores
MFA legados bloqueiam o link. A consulta retorna apenas a decisão de escopo,
nunca o hash. Assim, uma credencial bcrypt ainda não importada não é tratada
como ausência de credencial.

A resposta 201 contém `data.activationUrl` e `data.expiresAt`. O link tem token
de 32 bytes aleatórios no fragmento (`#action=admin-activate&token=...`), não em
query string; sua validade é de 30 minutos. A API guarda apenas o hash associado
à conta, empresa, emissor e versão de sessão. Uma emissão substitui links
administrativos, de ativação e de recuperação pendentes da mesma conta. O administrador deve entregar o link
ao titular por canal seguro e previamente confirmado. A resposta é `no-store`;
não grave o corpo, token ou link em logs, histórico, tickets ou ferramentas de
observabilidade. O link é uma credencial de portador até seu uso ou expiração.

`POST /v1/auth/admin-activation/consume` recebe exatamente `{ "token": "...",
"password": "..." }`. Sob bloqueio da conta e do token, reconfere validade,
empresa exclusiva, vínculo, ausência de credenciais e versão de sessão. O token
é consumido, a senha é armazenada como scrypt e sessões e outros tokens são
revogados na mesma transação. A resposta segue o contrato de autenticação
existente, inclusive desafio MFA quando aplicável. A transação registra os eventos
`issued` e `consumed` com ID do registro de token, empresa, emissor, alvo e hora
em `app_auth.admin_activation_audit`; não armazena token bruto nem hash na
tabela de auditoria. Falhas ou negações não geram registro nessa tabela;
requisições continuam registradas de forma resumida no log da API.

A página consumidora ainda precisa ser implementada: ela deve extrair o token
do fragmento, removê-lo imediatamente do histórico, evitar scripts de terceiros,
não incluir o token em URLs de rede e chamar o endpoint de consumo. Portanto,
este incremento é somente backend e o link não está integrado ao frontend atual.

## Banco e pré-condições futuras

`scripts/postgres/acl-lab/06-admin-activation-dev.sql` é uma etapa manual de
laboratório, não uma migration automática. Exige clone PostgreSQL 17 com ACLs
01/02 e fundação `app_auth`, schemas seguros e operador autorizado a criar
role, policy, função e tabelas. Ela cria um owner sem login/superusuário/BYPASSRLS
para ler apenas colunas dos vínculos, funcionários e das tabelas legadas
`auth.users`, `auth.identities` e `auth.mfa_factors` sob RLS, uma função restrita
de escopo, tabelas de token e auditoria e grants específicos. Roles são globais
ao cluster: use um cluster inteiro isolado e descartável. O nome e o marcador
não provam isolamento. Não use MAIN ou produção.

Exemplo de aplicação **posterior ao preparo do laboratório**, em uma única
sessão psql; não foi executado nesta rodada:

```sh
psql -X -v ON_ERROR_STOP=1 -d anjolav_acl_clone_exemplo \
  -c "SET anjolav.acl_clone_guard = 'CLONE_ISOLADO_SEM_PRODUCAO'" \
  -f scripts/postgres/acl-lab/06-admin-activation-dev.sql
```

Depois de validar em ambiente isolado, a API precisa de
`ANJOLAV_ADMIN_ACTIVATION_ENABLED=true` e
`ANJOLAV_ADMIN_ACTIVATION_PAGE_URL` explícita, sem query ou fragmento, na mesma
origem de `APP_ORIGIN`, usando HTTPS ou HTTP em localhost. A página deve existir
antes de os links serem entregues. Configure CORS e proxy sem registrar corpos,
Authorization, cookies, respostas ou fragmentos. Não habilite a flag na
instância existente apenas por aplicar o SQL.

## Limites e riscos

- As funções de autorização e owners são verificados por fingerprints, RLS e
  privilégios na chamada. Isso não substitui auditoria de todos os schemas,
  policies, triggers, privilégios herdados ou da implantação; qualquer alteração
  incompatível bloqueia a função em vez de fazer fallback.
- O login da API é confiável para definir claims transacionais; nunca entregue
  suas credenciais a clientes. A migração requer role sem login e policies
  específicas; não substitua isso por grants amplos em vínculos ou funcionários.
- O owner restrito recebe SELECT em `auth.users.encrypted_password` apenas sob
  RLS para o alvo; o helper verifica se está vazio e nunca retorna seu conteúdo.
  Se as três tabelas legadas não tiverem RLS, colunas ou policies compatíveis,
  a etapa falha. As mesmas cautelas de confidencialidade se aplicam a auditoria,
  triggers e logs do banco. Uma cópia legada antiga pode não refletir credenciais
  criadas depois do snapshot: mantenha-a reconciliada antes de emitir links.
- A associação é conferida na emissão e no consumo. Mudanças concorrentes de
  vínculos ou das permissões administrativas após a conferência não são uma
  garantia de revogação imediata. Se o emissor perder acesso após emitir um
  link, ele pode continuar válido até expirar; não há endpoint de revogação ou
  consulta de auditoria nesta entrega.
- Auditoria é somente inserção pela API, mas administradores do banco ainda
  podem alterá-la. Logs de proxies, clientes e backups ficam fora do controle
  desta implementação. Limitação por IP é local ao processo; use limites também
  no proxy.
- Contas com credenciais antigas ou múltiplas empresas precisam de outro fluxo
  aprovado. O mecanismo legado de ativação manual não foi substituído. O caminho
  bcrypt já integrado permanece separado e não é alterado por esta funcionalidade.
- Nenhum teste, acesso à VPS ou aplicação SQL foi realizado. São necessários
  ensaios isolados de permissões, MFA, outra empresa, múltiplos vínculos,
  concorrência, repetição/expiração de token, auditoria e vazamento em logs antes
  de qualquer disponibilização.
