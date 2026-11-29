# Ambientes AnjoLav: main e dev

Estado inicial: main e Supabase anjolav existentes, preservados. dev é a branch de desenvolvimento. Um projeto Supabase independente anjolav-dev e uma hospedagem separada ainda precisam ser provisionados. Não declare o ambiente pronto antes da homologação.

## Código e deploy
- main: produção, PR obrigatório, CI e aprovação de release. Proibir force push e exclusão. Configurar proteção no GitHub antes de usar o fluxo.
- dev: integração de alterações, branches feature/* e fix/*, CI local sem credenciais reais.
- A configuração .openai/hosting.json existente identifica a hospedagem de PRODUÇÃO. Nunca publicar dev nesse projeto. Criar um destino Sites independente ou outro host; manter configuração de destino e credenciais específicas fora do código compartilhado.
- Build dev: npm run build:dev; servidor: npm run dev; preencher .env.local a partir de .env.example, somente com projeto dev (ou Supabase local, project ID local e URL http://127.0.0.1:54321).
- Build produção: npm run build, com as variáveis explícitas de frontend.production.env.example e evidência de schema recente exigida pelo script atual. Somente a pipeline autorizada de main deve executar release.
- Os checks locais usam modo e2e com endpoint de loopback e credencial fictícia; não são homologação de banco remoto.
- Não usar o modo e2e para publicar um aplicativo.

## Banco e serviços
1. Confirmar organização, capacidade e custo do novo projeto. Não pausar nem apagar projetos existentes.
2. Criar anjolav-dev com ref/credenciais diferentes. Alternativa provisória: Supabase CLI + Docker local. Descobrir a versão da CLI e consultar --help. Inicializar configuração local e auditar migrações antes de aplicar. 
3. Comparar migrações em Git e catálogo atual, resolver divergências em dev. Reproduzir schema, tipos, índices, RLS, RPC, triggers, extensões, buckets/políticas, Auth, Edge Functions, agendamentos e webhooks. Não copiar dados reais, contas, sessões, arquivos, segredos ou histórico financeiro; seeds fictícios.
4. Separar credenciais/redirects de Auth, SMTP, provedores, filas, webhooks, cache/PWA e URLs por ambiente. DEV não pode emitir NFS-e, boletos, pagamentos ou enviar mensagens reais. Usar sandbox, mocks ou desativar no servidor. Validar RLS e autorização por tenant.
5. Configurar deploy de dev e main em destinos distintos; restringir tokens por projeto; jamais usar chaves de serviço no navegador. Guardar segredos no gerenciador do ambiente.
6. Auditar scripts/Edge Functions, referências a produção, migrações, jobs e configuração de hospedagem. Este commit protege o caminho principal do Vite, não comprova isolamento de todo o sistema.
7. Rodar npm ci, npm run preflight:production, npm run test:e2e; depois testes autenticados com usuários fictícios e banco DEV. Validar isolamento negativo e ausência de chamadas ao projeto de produção.

## Release
feature -> PR dev -> CI -> homologação dev -> PR main -> revisão de migrations, backup recuperável, aprovação -> migrations compatíveis -> Edge Functions -> frontend -> smoke tests. Registrar versão/tag e estratégia de rollback (código e banco separadamente). Nunca copiar dados do dev para main. Hotfix de main deve ser reintegrado a dev.
