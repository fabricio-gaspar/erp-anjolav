# Ambientes AnjoLav: main e dev

Estado atual: `main` permanece a branch de produção e `dev` é a branch de integração. O PostgreSQL 17 bruto já possui bancos `anjolav_main` e `anjolav_dev` isolados na VPS; o banco DEV não contém dados operacionais reais. Consulte [PostgreSQL MAIN e DEV](POSTGRES_MAIN_DEV.md) para o estado e o fluxo de promoção.

O frontend publicado ainda consome Supabase para autenticação, RLS, funções, arquivos e tempo real. Até existir uma camada substituta homologada, isso é uma transição de banco, não uma mudança de destino do site oficial.

## Código e deploy
- main: produção, PR obrigatório, CI e aprovação de release. Proibir force push e exclusão. Configurar proteção no GitHub antes de usar o fluxo.
- dev: integração de alterações, branches feature/* e fix/*, CI local sem credenciais reais.
- A configuração .openai/hosting.json existente identifica a hospedagem de PRODUÇÃO. Nunca publicar dev nesse projeto. Criar um destino Sites independente ou outro host; manter configuração de destino e credenciais específicas fora do código compartilhado.
- Build dev: npm run build:dev; servidor: npm run dev; preencher .env.local a partir de .env.example, somente com projeto dev (ou Supabase local, project ID local e URL http://127.0.0.1:54321).
- Build produção: npm run build, com as variáveis explícitas de frontend.production.env.example e evidência de schema recente exigida pelo script atual. Somente a pipeline autorizada de main deve executar release.
- Os checks locais usam modo e2e com endpoint de loopback e credencial fictícia; não são homologação de banco remoto.
- Não usar o modo e2e para publicar um aplicativo.

## Banco e serviços
1. Registre toda alteração nova do PostgreSQL em `database/postgres/migrations/`, sem reescrever o backup-base nem importar dados reais.
2. Aplique cada migration primeiro em `anjolav_dev`, com usuários e dados fictícios. DEV não pode emitir NFS-e, boletos, pagamentos ou mensagens reais.
3. Separe credenciais, redirecionamentos, provedores, filas, webhooks, cache/PWA e URLs por ambiente. Jamais use senha de MAIN, chaves de serviço ou segredos no navegador.
4. Antes de liberar, compare o catálogo, RLS, RPC, triggers, extensões, jobs e integrações necessários à função alterada. Uma cópia de dados não substitui Auth, Storage, Edge Functions ou Realtime.
5. Execute os gates locais e a CI; depois faça testes autenticados com usuários fictícios e banco DEV. Valide isolamento negativo e ausência de chamadas ao ambiente de produção.
6. Mantenha backup recuperável de MAIN antes de qualquer migration de produção e faça smoke tests após a aplicação.

## Release
feature -> PR dev -> CI -> homologação dev -> PR main -> revisão de migrations, backup recuperável, aprovação -> migrations compatíveis -> Edge Functions -> frontend -> smoke tests. Registrar versão/tag e estratégia de rollback (código e banco separadamente). Nunca copiar dados do dev para main. Hotfix de main deve ser reintegrado a dev.
