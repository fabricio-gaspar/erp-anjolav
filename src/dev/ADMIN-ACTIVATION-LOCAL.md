# Ativação administrativa: interface para laboratório local

Esta interface é opt-in, desabilitada por padrão. Requer exclusivamente o
servidor Vite de desenvolvimento, autenticação própria e acesso HTTP direto no
mesmo hostname de loopback para navegador e API. A flag não habilita a API nem
altera banco. Build e preview com a flag ativa são bloqueados. Não publique nem
encaminhe esta interface ou a API por proxy, túnel ou rede; restringir a escuta
local não impede por si só esses encaminhamentos.

Para um ensaio futuro, use cluster, dados e instância de API DEV isolados e um
perfil de navegador novo, sem extensões, service workers antigos ou dados de
outro ambiente. A API deve estar configurada para aceitar a origem do frontend
em CORS, com `APP_ORIGIN=http://127.0.0.1:8080`,
`ANJOLAV_ADMIN_ACTIVATION_PAGE_URL=http://127.0.0.1:8080/ativacao-admin` e,
**somente nesse laboratório depois das ACLs e revisão**, a flag de backend
`ANJOLAV_ADMIN_ACTIVATION_ENABLED=true`. A instalação exige os requisitos e
ressalvas de `services/core-api/ADMIN-ACTIVATION-DEV.md`; nada disso foi aplicado.
A API precisa de autenticação, sessão e, quando exigido, MFA de admin válidos;
o destino precisa ser conta elegível no mesmo tenant, sem credenciais. Não use
UUIDs, dados ou sessões reais no ensaio inicial. Confira também a configuração
local dos cookies e transporte antes de executar.

Exemplo de inicialização **posterior**, na raiz deste checkout, após instalar as
dependências pelo procedimento aprovado e iniciar a API isolada na porta usada:

```sh
VITE_APP_ENV=development VITE_DEV_AUTH_PROVIDER=core \
VITE_DEV_ADMIN_ACTIVATION=core VITE_CORE_API_DEV_ORIGIN=http://127.0.0.1:18080 \
npm run dev -- --host 127.0.0.1 --port 8080 --strictPort
```

Acesse `http://127.0.0.1:8080`, autentique um administrador e abra “Ativar
conta” na busca DEV, ou navegue até `/admin/ativacoes`. Informe o UUID da conta
destinatária conferido por meio independente; o tenant é obtido da sessão e a
API autoriza novamente a emissão. A tela mostra o link apenas para cópia manual,
sem SMTP, mensageria ou cópia automática. Confirme o destinatário e o canal antes
da entrega. Não grave o link em logs, tickets ou arquivos compartilhados.
Emissão de outro link para a mesma conta invalida o anterior.

Ao abrir `/ativacao-admin#action=admin-activate&token=…`, o código inicial
substitui imediatamente a entrada atual do histórico sem query ou fragmento,
antes de carregar o aplicativo e o roteador. O token fica somente em memória,
é retirado antes da única tentativa e é descartado ao sair da página. Se a
resposta falhar ou se perder, solicite outro link: a primeira tentativa pode
ter sido consumida. A senha não é armazenada no navegador pela aplicação. O
resultado pode exigir MFA. Use outra janela/perfil para o destinatário: o
consumo pode substituir o cookie de uma sessão já existente no mesmo navegador.

Limitações: o navegador inicialmente recebe o link completo, e a limpeza só
ocorre quando o JavaScript inicial executa; histórico sincronizado, capturas de
tela, extensões, service workers preexistentes, ferramentas de desenvolvimento,
clipboard manual, falhas no carregamento inicial ou comprometimento da máquina
podem expor o segredo. `replaceState` não limpa entradas antigas nem dados fora
da página. O bloqueio local não é barreira contra um túnel ou proxy. Um relógio
local muito divergente pode fazer o cliente rejeitar um link válido. O token
exibido pelo emissor permanece visível até ocultação, troca de destinatário,
saída da tela, expiração ou fim da sessão; não há revogação pela interface.
A validação de identidade, privilégios e unicidade é responsabilidade final do
backend, não do formulário. É necessária revisão e validação real isolada do
fluxo, de autorização, MFA, concorrência, logs, cookies e isolamento antes de
qualquer uso. Nenhum teste, envio, acesso a banco ou à VPS foi executado nesta
rodada.
