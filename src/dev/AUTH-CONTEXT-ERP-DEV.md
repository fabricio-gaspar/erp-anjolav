# Ponte da sessão própria ao ERP legado — DEV local

Incremento experimental no checkout isolado. A entrada continua desabilitada
por padrão: exige `VITE_APP_ENV=development`, `VITE_DEV_AUTH_PROVIDER=core`,
`VITE_DEV_LEGACY_AUTH=core`, servidor Vite (não build/preview) e frontend e API
HTTP diretos no mesmo hostname de loopback. O Vite escuta em 127.0.0.1 por
padrão nessa modalidade. Não encaminhe por túnel ou proxy, não use dados reais,
nem compartilhe origem/perfil com outros ambientes; use um perfil sem service
worker anterior. As flags de ativação e de
recuperação manuais são independentes e permanecem desligadas por padrão.

A entrada carrega o `App` real, o `AuthContext`, o login e o `ProtectedRoute`
existentes. A autenticação, restauração e logout usam a API própria; o desafio
MFA usa o contrato próprio. O contexto mantém `session` e `user` Supabase nulos
em modo core e expõe `provider`, `authenticated` e `authPhase` separadamente:
não há sessão ou identidade Supabase fabricada. O adaptador só aceita o contexto
se o funcionário, a empresa ativa e as propriedades de segurança forem válidos
e coerentes, incluindo MFA quando exigido. Um contexto inválido bloqueia acesso.
O cache React Query é limpo quando muda a sessão e ao sair.

O backend legado ainda consulta permissões de área e módulo no Supabase e os
componentes operacionais ainda fazem diversas leituras, gravações e efeitos por
esse cliente. Por isso o `ProtectedRoute` autentica a sessão core, encaminha
MFA e **bloqueia todas as telas operacionais legadas**, inclusive para admin.
Nenhuma permissão é inferida do funcionário, do papel da empresa ou de um JWT.
A flag local substitui exclusivamente os imports do cliente legado por uma
barreira que lança erro em qualquer acesso: ela não fornece dados, identidade,
permissões nem respostas simuladas. O portal público também é bloqueado nesse
modo. No modo padrão essa substituição não é aplicada.

A tela de ativação administrativa pode ser acessada no ERP quando seu opt-in
local e as condições do backend forem satisfeitos. Não há envio de mensagens.
A recuperação automática não possui entrega segura configurada; a opção de
consumo manual limitada ao laboratório e seus riscos estão em
`AUTH-FLUXOS-DEV.md`. O cancelamento de MFA encerra apenas o desafio local;
a restauração de sessão exige ação explícita na tela de login.

Limites antes de liberar qualquer tela: implementar contratos próprios de
permissão por área/módulo com tenant e revogação, migrar todos os acessos e
associações daquela tela para a API com autorização no servidor, revisar efeitos
indiretos (incluindo offline, armazenamento, notificações e logout global), e
validar isolamento, navegação, concorrência, expiração, MFA e segurança em
laboratório. O cliente Supabase não é adaptador da sessão própria; componentes
que dependem de `session` ou `user` ainda precisam migrar. A barreira de cliente
é defesa adicional de interface, nunca substitui autorização no backend.

Nenhum teste ou publicação foi executado; revisão estática de tipos não comprova
comportamento. Não houve acesso à VPS, banco, MAIN ou dados reais.
