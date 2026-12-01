# Cadastro de clientes: ACL candidata, não aplicada

A evidência recebida para o DEV informa 9/22 colunas de `clientes` com SELECT
para `anjolav_api` e 0/20 de `enderecos_clientes`; a policy de endereços chama
`private.can_access_client(uuid)`, sem EXECUTE para a API e com owner
`anjolav_acl_quarantine`. Nada foi consultado ou aplicado nessa instância por
esta entrega. `00-inventario-somente-leitura.sql` prepara inspeção de metadados
sem dados dos clientes. `01-grants-candidatos-bloqueados.sql` contém somente um
rascunho de grants por coluna, bloqueado por erro deliberado e ROLLBACK; não
concede EXECUTE à função em quarentena nem altera o banco automaticamente.
As colunas propostas incluem as exigidas pelo retorno dos formulários, pelos
filtros, ordenação e bloqueio da linha pai; sua necessidade real deve ser
verificada também para triggers e funções antes de conceder qualquer privilégio.

## Proposta invoker e diferenças

A definição informada da função antiga é `is_tenant_admin(current_tenant_id())
OR EXISTS (cliente de mesma empresa cuja área é acessível)`. A proposta em
`02-helper-invoker-proposto-bloqueado.sql` consulta o cliente como invocador,
sujeito à RLS, e exige que ele exista e pertença à empresa ativa. Ela não troca
policies, não altera a função original e está bloqueada antes do CREATE/GRANT.

Ela **não é comprovadamente equivalente**: o primeiro ramo antigo pode aceitar
ID nulo, inexistente ou de outra empresa para um administrador, enquanto o helper
proposto nega. A policy de endereços por tenant e a FK composta validada podem
restringir os casos alcançáveis, mas isso precisa ser provado. Além disso, RLS
de `clientes` exige acesso a módulo e área; a função antiga, SECURITY DEFINER,
pode ver uma linha que o invocador não vê. Também faltam comprovar owner da
função antiga, privilégios dos seus auxiliares, policies adicionais, grants
herdados, comportamento com NULL, admin, usuário não membro e MFA. Menos acesso
não é equivalência funcional; não substitua a função global, pois ela atende
outros módulos.

Uma policy adicional permissiva é combinada por OR e não garante que a policy
antiga, com chamada sem EXECUTE, deixe de ser avaliada. A eventual substituição
deve ser restrita à role/ação e ambiente após revisão das policies existentes,
sem conceder EXECUTE genérico para tirar a função da quarentena. A inspeção
das policies de clientes conhecidas não mostra chamada a `can_access_client`,
mas isso não prova ausência de recursão: verifique TODAS as policies aplicáveis,
funções e dependências transitivas do clone, inclusive membership e chamadas
dinâmicas. O guard atual da API verifica role, contexto e RLS e permanece
bloqueado até uma auditoria explícita dos triggers SECURITY DEFINER; retirar um
trigger não demonstra segurança ou preservação de índice/duplicidade.

## Validação futura no clone

Depois de identificar por meios independentes um cluster descartável, faça um
ensaio transacional com fixtures inventadas, rollback integral e role
`anjolav_api`, sem relaxar RLS. Avalie pares de empresa/cliente: mesmo tenant,
outro tenant, inexistente e NULL; admin e membro com/sem módulo, cada área,
sem vínculo e MFA pendente; cliente ativo/inativo; endereços existentes e FK
composta. Compare separadamente a decisão da função antiga e da candidata e o
resultado da policy completa de endereços para SELECT/INSERT/UPDATE. Para obter
a decisão antiga sem liberar a função em quarentena, qualquer helper temporário
de comparação precisa ter owner e privilégios auditados e ser removido no
rollback. Teste explicitamente a detecção de recursão e o contexto de role nas
subconsultas; falha, erro de privilégio ou divergência bloqueia a troca.

Revise os triggers que mantêm índice de busca e duplicidade, donos, corpos e
outras funções chamadas; a checagem genérica de RLS ou o nome do banco não
prova isolamento. Prepare unicidade de endereço principal, integridade de
cliente/tenant, concorrência e idempotência antes de liberar gravação. Os
arquivos não fazem essa validação e nenhuma alteração foi aplicada ao banco.
