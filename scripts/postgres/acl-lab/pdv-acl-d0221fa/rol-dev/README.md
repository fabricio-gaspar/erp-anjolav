# Criação e baixa de ROL — preparação para DEV descartável

## Criação doméstica de balcão na base `24221f3`

`04-criar-rol-domestico.sql` habilita `POST /v1/pdv/orders/create` com
`area: "residencial"` no PostgreSQL próprio. A API exige sessão ativa, empresa
ativa da sessão, área residencial, módulo Caixa e atendente ativo. O recorte
aceita clientes domésticos e residenciais legados, recebimento e entrega de
balcão e pagamento na retirada. Um caixa informado nessa modalidade é
ignorado. Coleta, delivery, pagamento na entrada, faturamento e exceção de
capacidade ficam fora deste recorte. A fila offline e a criação industrial
continuam pelos caminhos legados em quarentena.

A função privada adapta o SQL de origem de preço, capacidade e lançamento,
mantém os gatilhos de origem e grava ordem, itens e histórico inicial numa
única transação. Confere os eventos de auditoria de cada inserção com o ID do
operador antes do commit. Uma chave repetida pelo mesmo operador com os mesmos
dados efetivos devolve o mesmo ROL com `idempotent: true`. Nesse caso
`capacity.reserved` é nulo, pois o agregado anterior à criação não é persistido.
Uma chave reaproveitada com dados diferentes retorna 409.

Pré-requisitos para aplicação pelo administrador no clone isolado:

1. Usar o esquema PostgreSQL 17 restaurado com as tabelas, RLS, índices únicos e
   gatilhos originais. Revisar as ACLs e owners pelo
   `02-inventario-transitivo.sql`. Confirmar o isolamento físico do destino
   antes de definir `anjolav.acl_clone_guard = 'CLONE_ISOLADO_SEM_PRODUCAO'`
   na sessão do `psql` e executar `04-criar-rol-domestico.sql`.
2. Ter a autenticação própria, `anjolav_api` e `anjolav_context_owner`
   com os grants e definições verificados por `guardContext`, e habilitar
   `ANJOLAV_PDV_ENABLED` na API local.
3. Ter os gatilhos de numeração, auditoria, tenant, atendente, tabela de
   preço e acréscimo expresso operacionais com os seus owners e dependências
   efetivos. Para auditoria, o SQL confere os dois gatilhos de INSERT e o
   acesso de seu owner a `auth.uid`, à função de redação e à escrita em
   `audit_events`. A RLS também precisa permitir essa escrita. Os gatilhos
   que ainda executam sob o owner de quarentena precisam de reconciliação
   própria. Este script preserva os owners existentes. Só o ponto de entrada
   recebe EXECUTE para `anjolav_api`, sem acesso direto às escritas.

Para suspender a entrada nova, revogar EXECUTE em
`private.criar_rol_domestico(uuid,uuid,date,date,boolean,numeric,numeric,text,jsonb,text)`
de `anjolav_api`. A rota retorna 503 até o grant ser restaurado.

O ensaio usou uma cópia descartável, só de esquema, de
`anjolav_acl_clone_synthetic`. A cópia intacta bloqueou a instalação por
falta de privilégios de auditoria. Para o ensaio funcional, os owners
privilegiados de auditoria, tenant, atendente, snapshot/validação de preço e
acréscimo expresso foram restaurados como `postgres` apenas nessa cópia.
O ensaio percorreu a API com login real e registros fictícios e verificou
preço personalizado, urgência, desconto, capacidade, isolamento, criação,
repetição, numeração e rollback quando faltou auditoria. Dois operadores
disputaram a mesma capacidade, com uma única criação bem-sucedida. Também foi
verificada a ausência de pagamentos e de acesso direto de escrita pela API.
O ensaio não homologa os owners do DEV persistente.

## Preparação anterior das rotinas legadas

Preparado na base candidata `/private/tmp/anjolav-ui-integracao`, HEAD `db4fa730064b39e328ca010d74d78ae27acba4c2`, com os artefatos PDV integrados anteriormente a partir de `d0221fa32c289a3d1612ff245e38d4d2fa355dac`. Nenhum SQL foi aplicado e nenhum teste foi executado. O trabalho não libera a API para criar ou baixar ROLs.

`01-preparar-rol-dev.sql` é transacional e repetível no mesmo estado: aceita o corpo original ou exatamente o próprio patch e recusa outras alterações. É executável somente pelo caminho do cluster descartável PostgreSQL 17 criado pelo roteiro `../pagamento-replay-dev/admin-descartavel/run-local.sh rol-apply ...`. Ele exige o resultado de `controlled-apply` anterior (helper de autorização já isolado) e seus mesmos argumentos de arquivo de roles, SHA-256, dump de esquema sintético e diretório de saída. O roteiro salva inventários antes/depois e um dump somente de esquema; no modo de ROL salva também uma cópia do manifesto de roles incluindo o novo owner. Os artefatos contêm metadados potencialmente sensíveis. Uma mudança do catálogo em relação às pré-condições provoca rollback; o nome do banco e um marcador, por si, não demonstram isolamento.

`02-inventario-transitivo.sql`, acessível pelo modo `rol-inventory` do mesmo roteiro, lê somente catálogo e informa funções, corpos, hashes, triggers, owners, policies, ACLs, referências registradas em `pg_depend` e privilégios efetivos sobre as tabelas dos fluxos. Ele não executa as funções nem consulta dados de negócio. `pg_depend` e referências textuais não demonstram todas as chamadas em PL/pgSQL ou SQL dinâmico.

`03-reverter-corpos-rol-dev.sql`, acessível pelo modo `rol-rollback`, restaura somente os três corpos antigos em uma transação, com verificação das definições e preservação de OID, owner, ACL e configuração. Aceita o corpo original ou os patches de criação em suas duas versões, inclusive a anterior sem o bloqueio adicional de replay; qualquer outro estado aborta. O roteiro também exporta um dump sintético somente de esquema do estado revertido, identificado como `anjolav-rol-revertido-*`; exige `pg_dump` 17 e mantém o arquivo de roles de entrada. As definições restauradas mantêm defeitos e devem permanecer em quarentena. A reversão não revoga grants nem remove as policies preparatórias.

## Correções de funções, ainda em quarentena

- `criar_pedido_atendimento_v2` e `criar_venda_pdv_com_taxa`: antes da leitura do cliente, exigem sessão autenticada, `_criado_por = auth.uid()` e tenant atual não nulo; o SELECT do cliente também filtra pelo tenant. A rotina externa também rejeita com `P4A01` o replay que a rotina interna reconhecer como idempotente, antes de ler a ordem ou retornar detalhes; um resultado interno sem o campo booleano esperado falha com `P4A02`. Isso é uma contenção: a operação não volta a funcionar como replay até existir fingerprint completo. O patch aceita a versão anterior somente com a validação de ator e a substitui de forma determinística. O patch é ancorado nas definições de origem MD5 `16015f7da69bace3ad8ee2625ce4b9ae` e `2d01ded68a5cc4e0d38290323ac4c495`, conferindo a reconstrução da definição original após a mudança. Não altera assinatura, owner ou ACL e não concede EXECUTE.
- `dar_baixa_rol_pdv`: requer ator e tenant, módulo, área e autorização do ator; busca e bloqueia a ordem no tenant, soma pagamentos do mesmo tenant e atualiza por ID e tenant. Preserva a regra observada na origem de exigir quitação também para faturados. A definição reconstruída da origem tem MD5 `832104681a90c872b6f1a3e68c334c14`; a proposta tem MD5 `614189c3ac67ef76b29494fbf05cad3c`. A correção também exige funcionário ativo conforme `pdv_actor_allowed`, o que pode restringir operadores aceitos anteriormente.
- Como contenção, a função interna proposta também recusa **novas** vendas `faturado` com `P4A03` depois de validar o ator e consultar a condição do cliente, antes dos INSERTs de criação. Um replay pode retornar da função interna antes desse guard; a função externa candidata o rejeita com `P4A01`. Essa restrição intencional permanece até reconciliar o trigger e não faz a API tratar `P4A03` automaticamente.
- A criação ainda usa `SELECT *` e a idempotência da venda não cobre todos os campos externos de atendimento. A capacidade pode ser consultada antes de reconhecer o replay. Essas funções não devem receber EXECUTE até corrigir fingerprint, replay e dependências, e reconciliar seus acessos. A API candidata continua fixada nos hashes e owners legados, não trata os novos SQLSTATEs aqui e rejeita os corpos corrigidos; uma configuração indevida que conceda acesso aos corpos legados poderia satisfazer seu guard atual. Manter as funções em quarentena e a funcionalidade desligada até integração própria.

## Role e RLS preparadas para baixa

`anjolav_pdv_baixa_owner` é NOLOGIN, NOINHERIT, sem superusuário, BYPASSRLS, memberships, propriedade de relação ou CREATE em schema. O SQL recusa privilégios adicionais, grant options e policies inesperadas aplicáveis; revalida as dez funções de contexto, o helper e as policies de contexto da etapa 02. Ele não atribui nenhuma função a essa role e não concede EXECUTE à API.

Concessões previstas exclusivamente para a role de baixa:

| Objeto | Privilégio e finalidade |
| --- | --- |
| `ordens_servico` | SELECT de `id, tenant_id, origem, status, valor_total, data_entrega`; UPDATE de `status, data_entrega, status_logistica, updated_at`. O UPDATE também permite o lock da ordem usado pela rotina. |
| `pdv_pagamentos` | SELECT de `tenant_id, ordem_servico_id, status, valor` para calcular o saldo. |
| `auth`, `private`, `public` | USAGE; EXECUTE apenas em `auth.uid`, `current_tenant_id`, `has_any_module_access`, `can_access_area` e `pdv_actor_allowed`. |

A policy SELECT de ordens e a policy UPDATE com USING e WITH CHECK exigem ator, tenant, módulo e área. A policy SELECT de pagamentos exige tenant e ordem visível à role. O SQL compara policies existentes com expressões temporárias compiladas e aborta em divergência; isso pode rejeitar uma expressão equivalente. Não há INSERT, DELETE, acesso geral por tabela ou grant à API. A origem usa policies permissivas combinadas por OR, motivo pelo qual o script recusa outras policies aplicáveis a essa role. A semântica das policies precisa continuar estável após a migração.

## Bloqueios para liberar as escritas

Os triggers de ordens, itens, pagamentos, movimentações e lançamentos alcançam auditoria, numeração, histórico, fidelidade, lançamentos e validações. O usuário informou consulta read-only no DEV real que confirma em `public.itens_lancamento` um trigger da função `private.guard_linked_pdv_items()` ativo (`tgenabled = 'O'`), com owner da função `postgres`, além de `auditar_registro_selecionado` e `enforce_row_tenant` ativos e com owners em quarentena. A definição local de `private.guard_linked_pdv_items` (`supabase/migrations/20261128185054_maintenance_linked_orders.sql`) pode rejeitar INSERT vinculado com ator autenticado; faltam confirmação dos eventos e `WHEN` do trigger DEV, do hash/corpo da função e da visibilidade do lançamento por RLS. O owner `postgres` por si só não significa que o trigger execute como superusuário: a definição local é SECURITY INVOKER, e `prosecdef` no DEV não foi informado. O inventário preparado inclui esses metadados para conferência posterior. O mesmo trigger usa identidade de owner de funções específicas para exceções; juntar owners pode ampliar indevidamente essas exceções. Não foi proposto contorno para o trigger. Os privilégios de suas funções, SQL dinâmico, sequences, cascatas e RLS não estão reconciliados; `private.guard_linked_pdv_items` depende inclusive de comparação de owners. Não desabilitar triggers nem conceder acessos amplos para contornar falhas. Antes de permitir a baixa é necessário comprovar que a role vê todos os pagamentos relevantes da ordem e que todos os caminhos de gravação serializam com o lock da ordem. O resumo pode ficar incorreto se houver caminho concorrente que não respeite esse lock.

As concessões são preparatórias e não são um pacote completo de reversão de ACL: uma role pré-existente pode ter recebido parte dos mesmos privilégios antes desta migração. Para desfazê-las sem revogar direitos alheios é necessário comparar o inventário anterior com o posterior. O rollback anterior `controlled-rollback` deve abortar enquanto houver o grant adicional do helper à role de baixa; não contorne seu guard. Restaurar corpos antigos só é aceitável mantendo as funções em quarentena.

Nada foi aplicado no DEV persistente, VPS ou produção. A compilação PostgreSQL, idempotência em execução, RLS e efeitos transacionais ainda não foram verificados, conforme a instrução de não executar testes.
