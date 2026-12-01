# Configurações financeiras — migração DEV

Categorias financeiras (receita/despesa, cor, ordem e situação) e centros de custo (nome, descrição e situação) usam a API própria na tela `/dev/configuracoes-financeiras`. Arquivar preserva os vínculos históricos; não há exclusão. A categoria não pode mudar de tipo depois de criada. A edição compara os valores originais para evitar sobrescrever alterações simultâneas. Consultas são paginadas em 100 registros.

Este fluxo é independente das telas legadas de Contas, que ainda usam Supabase. Ele não cria nem copia dados; opera sobre as tabelas existentes na empresa selecionada. Não integra as telas originais de Configurações e não libera a migração financeira completa.

## Disponibilidade e condições

O código está desligado por padrão. O servidor exige `ANJOLAV_APP_ENV=development` e `ANJOLAV_ADMIN_FINANCE_SETTINGS_ENABLED=true`; o frontend Core DEV exige `VITE_DEV_ADMIN_FINANCE_SETTINGS=core`. Ambos os opt-ins não concedem direitos no banco. A API exige sessão válida, papel `anjolav_api`, banco `anjolav_dev_proprio` ou clone `anjolav_acl_clone_*`, RLS ativa, contexto íntegro, empresa da sessão, administrador ativo e MFA conforme a política da empresa. A escrita também bloqueia triggers ou regras de INSERT/UPDATE não inventariadas. Outros nomes de banco, inclusive MAIN, são recusados.

**Pendente antes de uso:** inventariar políticas, grants, defaults, funções, triggers e regras das duas tabelas e suas dependências em PostgreSQL restaurado isolado. Preparar e revisar grants mínimos e políticas específicas para `anjolav_api`, sem BYPASSRLS ou acesso indevido por outras policies permissivas. Testar com duas empresas, administradores e usuários sem acesso, MFA, RLS, conflitos, arquivamento e restauração. Validar os efeitos dos triggers existentes antes de permitir escritas; a proteção atual pode bloqueá-las. A alteração de ACL e a homologação não foram executadas por esta entrega. Logs operacionais não são uma trilha de auditoria transacional; definir e testar auditoria apropriada antes de liberar o uso operacional.

Execute `npm run test:core-api` e `npm run typecheck`. Os testes unitários simulam o banco; eles não substituem testes com PostgreSQL/RLS reais nem uma verificação ponta a ponta no navegador.
