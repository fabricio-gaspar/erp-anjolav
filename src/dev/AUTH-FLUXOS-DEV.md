# Autenticação e recuperação no frontend DEV

O modo existente `VITE_DEV_AUTH_PROVIDER=core`, explicitamente associado a
`VITE_APP_ENV=development` e à origem DEV autorizada, usa os formulários de
login existentes com a API própria. As sessões, restauração, logout e desafios
MFA continuam no `CoreAuthProvider`; o acesso a módulos não migrados permanece
bloqueado. Sem esse opt-in, o fluxo normal do ERP permanece separado. Não use
este checkout para publicar ou acessar dados reais.

A ativação administrativa já integrada tem opt-in independente e permanece
desabilitada por padrão; veja `ADMIN-ACTIVATION-LOCAL.md`. A verificação final
de administrador, empresa, conta, uso único e auditoria é responsabilidade
da API. A emissão e a entrega são manuais e não enviam mensagens. A versão
legada de ativação e seu emissor manual continuam existindo fora desse novo
fluxo; não os considere equivalentes à autorização administrativa.

A API atual retorna aceite genérico para pedido de recuperação mesmo quando
`AUTH_TOKEN_DELIVERY=disabled`, sem entregar o token. Em modo `console`, ela
registra e-mail e token em um link de query; essa alternativa não é um canal
seguro. O frontend DEV deste incremento não solicita tokens: informa a
indisponibilidade da entrega automática. Não ative a entrega por console para
contas ou dados reais. Um sistema confiável de emissão e entrega continua sendo
um bloqueio para recuperação real de ponta a ponta.

Para ensaio **posterior** com instância e dados fictícios isolados, é possível
habilitar `VITE_DEV_MANUAL_PASSWORD_RESET=core` juntamente com o modo core e o
servidor Vite local; o padrão é desligado. Exige API HTTP local no mesmo hostname
de loopback e não funciona em build, preview ou DEV remoto. Em `/reset-password`,
o usuário informa um token válido de 32 bytes em base64url, previamente emitido
e entregue por um mecanismo autorizado independente, e uma nova senha. Este
incremento **não fornece esse mecanismo de emissão ou entrega**; uma fixture
isolada deverá prepará-lo para uma validação futura. A API consome o token,
revoga sessões conforme seu contrato e pode solicitar MFA. A tela elimina os
valores dos campos antes do POST e não tenta novamente após resposta incerta.

A interface DEV recusa URLs de recuperação contendo query ou fragmento e tenta
removê-los da entrada atual do histórico antes de iniciar a aplicação. Isso não
protege o token já presente no pedido HTTP inicial, logs de servidor, histórico
sincronizado, extensões ou cópias; não abra os links emitidos pelo modo console.
A tela manual usa memória e campos DOM temporários, mas navegador, extensões,
clipboard e ferramenta de desenvolvimento continuam podendo observar dados.
Use perfil local descartável sem service worker antigo, proxy ou túnel. O backend
pode substituir o cookie de uma sessão já existente; use um perfil separado.
Loopback não impede exposição por túnel configurado externamente.

A recuperação segura exige ainda um canal de emissão e entrega com autenticação,
confidencialidade, limitação de tentativas e auditoria, análise de revogação e
concorrência, e ensaio real de MFA, sessão/cookie, token vencido, duplicado,
replay, link perdido e vazamento em logs. Nesta rodada não houve testes, acesso
a dados ou banco, mensagens, publicação, alterações de MAIN ou acesso à VPS.

A navegação CORE DEV também oferece `/dev/minha-senha`: exige sessão própria
ativa e senha atual, aplica as regras da API e chama seu endpoint de alteração.
A API revoga as sessões anteriores e emite outra; a interface confere a identidade
do token, recarrega o contexto e renova o escopo do cache. Se a resposta ou o
contexto não puderem ser confirmados, remove o token local e pede novo login,
pois a alteração pode já ter ocorrido. A recuperação automática continua
indisponível. O fluxo legado do Supabase e o bloqueio das telas legadas em modo
core não foram alterados. Este código é restrito à entrada CORE DEV; não habilita
recursos em servidores e ainda precisa de ensaio integrado com dados fictícios.
