# Criação e baixa de ROL — preparação para DEV descartável

Preparado no checkout isolado sobre `d0221fa32c289a3d1612ff245e38d4d2fa355dac`. Nenhum SQL foi aplicado e nenhum teste foi executado. O trabalho não libera a API para criar ou baixar ROLs.

`01-preparar-rol-dev.sql` é transacional e repetível no mesmo estado: aceita o corpo original ou exatamente o próprio patch e recusa outras alterações. É executável somente pelo caminho do cluster descartável PostgreSQL 17 criado pelo roteiro `../pagamento-replay-dev/admin-descartavel/run-local.sh rol-apply ...`. Ele exige o resultado de `controlled-apply` anterior (helper de autorização já isolado) e seus mesmos argumentos de arquivo de roles, SHA-256, dump de esquema sintético e diretório de saída. O roteiro salva inventários antes/depois e um dump somente de esquema; no modo de ROL salva também uma cópia do manifesto de roles incluindo o novo owner. Os artefatos contêm metadados potencialmente sensíveis. Uma mudança do catálogo em relação às pré-condições provoca rollback; o nome do banco e um marcador, por si, não demonstram isolamento.

`02-inventario-transitivo.sql`, acessível pelo modo `rol-inventory` do mesmo roteiro, lê somente catálogo e informa funções, corpos, hashes, triggers, owners, policies, ACLs e privilégios efetivos sobre as tabelas dos fluxos. Ele não executa as funções nem consulta dados de negócio. `pg_depend` e referências textuais não demonstram todas as chamadas em PL/pgSQL ou SQL dinâmico.

## Correções de funções, ainda em quarentena

- `criar_pedido_atendimento_v2` e `criar_venda_pdv_com_taxa`: antes da leitura do cliente, exigem sessão autenticada, `_criado_por = auth.uid()` e tenant atual não nulo; o SELECT do cliente também filtra pelo tenant. O patch é ancorado nas definições de origem MD5 `16015f7da69bace3ad8ee2625ce4b9ae` e `2d01ded68a5cc4e0d38290323ac4c495`, conferindo a reconstrução da definição original após a mudança. Não altera assinatura, owner ou ACL e não concede EXECUTE.
- `dar_baixa_rol_pdv`: requer ator e tenant, módulo, área e autorização do ator; busca e bloqueia a ordem no tenant, soma pagamentos do mesmo tenant e atualiza por ID e tenant. Preserva a regra observada na origem de exigir quitação também para faturados. A definição reconstruída da origem tem MD5 `832104681a90c872b6f1a3e68c334c14`; a proposta tem MD5 `614189c3ac67ef76b29494fbf05cad3c`. A correção também exige funcionário ativo conforme `pdv_actor_allowed`, o que pode restringir operadores aceitos anteriormente.
- A criação ainda usa `SELECT *` e a idempotência da venda não cobre todos os campos externos de atendimento. A capacidade pode ser consultada antes de reconhecer o replay. Essas funções não devem receber EXECUTE até corrigir fingerprint, replay e dependências, e reconciliar seus acessos. O guard atual da API rejeita os corpos novos e continua fechado.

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

Os triggers de ordens, itens, pagamentos, movimentações e lançamentos alcançam auditoria, numeração, histórico, fidelidade, lançamentos e validações. Os privilégios de suas funções, SQL dinâmico, sequences, cascatas e RLS não estão reconciliados; `private.guard_linked_pdv_items` depende inclusive de comparação de owners. Não desabilitar triggers nem conceder acessos amplos para contornar falhas. Antes de permitir a baixa é necessário comprovar que a role vê todos os pagamentos relevantes da ordem e que todos os caminhos de gravação serializam com o lock da ordem. O resumo pode ficar incorreto se houver caminho concorrente que não respeite esse lock.

As concessões são preparatórias e não são um pacote completo de reversão de ACL: uma role pré-existente pode ter recebido parte dos mesmos privilégios antes desta migração. Para desfazê-las sem revogar direitos alheios é necessário comparar o inventário anterior com o posterior. O rollback anterior `controlled-rollback` deve abortar enquanto houver o grant adicional do helper à role de baixa; não contorne seu guard. Restaurar corpos antigos só é aceitável mantendo as funções em quarentena.

Nada foi aplicado no DEV persistente, VPS ou produção. A compilação PostgreSQL, idempotência em execução, RLS e efeitos transacionais ainda não foram verificados, conforme a instrução de não executar testes.
