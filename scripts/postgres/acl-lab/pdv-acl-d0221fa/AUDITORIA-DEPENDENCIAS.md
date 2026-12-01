# Evidências de catálogo da origem

Consulta de metadados realizada nesta rodada por conector read-only; nenhum dado de negócio e nenhuma rotina foram executados. Os hashes são MD5 de `pg_get_functiondef` e servem para detectar deriva, não para provar segurança. As referências abaixo foram extraídas dos corpos; referências textuais não substituem análise dos corpos, overloads, triggers, defaults, cascatas, RLS, SQL dinâmico e execução por outros owners.

| Função | MD5 | Referências identificadas |
| --- | --- | --- |
| `public.criar_pedido_atendimento_v2` | `16015f7da69bace3ad8ee2625ce4b9ae` | `private.pdv_actor_allowed`, `public.criar_venda_pdv_com_taxa`, clientes, ordens, itens, configurações gerais, regras comerciais e capacidades. |
| `public.criar_venda_pdv_com_taxa` | `2d01ded68a5cc4e0d38290323ac4c495` | `private.pdv_actor_allowed`, `public.registrar_pagamento_pdv`; clientes, funcionário, caixa, configuração de pagamento, preços especiais, produtos, ordens, itens e lançamentos. |
| `public.registrar_pagamento_pdv` | `4db725fe108e77452d80e1c2e18fd802` | `private.pdv_actor_allowed`, `private.recalcular_pagamento_os`; ordens, pagamentos, caixa, movimentações, categorias financeiras e centros de custo. |
| `public.registrar_pagamentos_pdv_lote` | `aa9b77fad20000a0486579c70695c1a9` | `public.registrar_pagamento_pdv`, ordens e pagamentos. |
| `public.dar_baixa_rol_pdv` | `832104681a90c872b6f1a3e68c334c14` | `private.current_tenant_id`, `private.has_any_module_access`, ordens e pagamentos. |
| `public.registrar_posicao_item_rol` | `42ffdf64e57c83662e8a9fdd12df7f9f` | INVOKER; `auth.uid`, `private.has_any_module_access`, ordens e itens; policies e triggers adicionam dependências. |
| `private.pdv_actor_allowed` | `d3a96eeda8c4a8d5e02e1087e1e64a58` | tenant memberships, tenants, funcionários, módulos e áreas. |
| `private.recalcular_pagamento_os` | `f350b5543cbde09bdfbdb41f36b8d1c6` | ordens e pagamentos. |
| `private.can_access_order` | `4fe48dd6b5a0e4b267df118dc04b9ea2` | tenant atual, admin e área; SELECT em ordens. |

Triggers identificados em tabelas modificadas revelam outros caminhos:

- `private.assign_and_validate_row_tenant` (`fccb2d7a920122cc68cd17edea99fa08`) chama contexto e lê tenants.
- `private.write_audit_event` (`a2ba3fc4d974e2885c54527d1473437d`) chama `private.redact_audit_data` e grava `public.audit_events`.
- `private.processar_credito_fidelidade_pagamento` (`25a424feaa9890ea5f26f4a2444e4d68`) chama `private.creditar_pontos_fidelidade_ordem`.
- `private.sincronizar_acrescimo_express_por_item` (`262b4f52a5bd0c2527434561203fbc7c`) chama `private.calcular_acrescimo_express_rol` e acessa ordens.
- `private.guard_linked_pdv_items` (`9fc054baf3bc9ea9659fae2cde7a55e8`) é INVOKER e referencia `private.can_access_order`, `private.esvaziar_entidades`, `public.registrar_entrega_parcial_pedido`, contexto e lançamentos. A origem compara owners no corpo, portanto transferir funções pode alterar sua lógica.
- `private.sync_pdv_launch_status` (`412005c02c5123c6381c07a4cadcabdf`) acessa lançamentos; `private.pdv_set_movement_operation` (`4ceb507384bed799b29e282289c92b69`) acessa ordens; `private.set_cash_movement_actor` (`b5fbe561080bb8c80e3e23554aaa2c95`) usa `auth.uid` e pagamentos.
- `public.validar_tabela_item_rol` (`783dd56b7b69e52149acf951aeade232`) acessa ordens e produtos. `public.registrar_historico_status`, números de OS/ROL e outros triggers de atualização também requerem auditoria de efeitos e privilégios.

Na origem, as tabelas analisadas usam RLS; as policies `tenant_select` de `clientes` e `ordens_servico` têm hashes de expressão, sob `search_path=pg_catalog`, respectivamente `08202d9a435d235d3a55b153657ead49` e `c3e143f61a46c3d5db5d5efa10d6cbda`. A policy de itens chama `private.can_access_order`; a policy de leitura de pagamentos é `private.is_tenant_admin(tenant_id)`. Owner da origem ser `postgres` não informa owner nem privilégios do clone. Essas evidências não autorizam conceder EXECUTE nem ownership.


## Revisão adicional da base candidata `db4fa73`

- **DEV real — evidência fornecida pelo usuário nesta conversa, obtida por consulta read-only:** `public.itens_lancamento` tem trigger associado a `private.guard_linked_pdv_items()` com `tgenabled = 'O'`; o owner da função é `postgres`. Também foram informados como ativos os triggers `auditar_registro_selecionado` e `enforce_row_tenant`, com owners em quarentena. A consulta, seu timestamp, o nome exato da role de quarentena, os eventos, a condição `WHEN`, `prosecdef` e os hashes das definições DEV não foram fornecidos; não foram verificados por este agente.
- Na definição **local** mais recente de `private.guard_linked_pdv_items`, em `supabase/migrations/20261128185054_maintenance_linked_orders.sql`, um INSERT em `itens_lancamento` com lançamento vinculado é rejeitado quando `auth.uid()` não é nulo e o SELECT do trigger enxerga o lançamento. `criar_venda_pdv_com_taxa` cria lançamento e itens para cliente faturado autenticado. A associação ativa foi confirmada pelo usuário; ainda falta confirmar no DEV o evento INSERT, a condição do trigger, o hash/corpo e a visibilidade sob RLS. Portanto, o bloqueio do fluxo é uma inferência fundamentada, não um comportamento testado.
- A definição local de `private.guard_linked_pdv_items` é SECURITY INVOKER. O owner `postgres` informado para a função no DEV, isoladamente, não prova execução como superusuário; `prosecdef` e a definição efetiva DEV continuam a conferir. A migration local de `auditar_registro_selecionado` descreve trigger de DELETE condicionado, mas o evento e a condição no DEV também não foram confirmados; não presumir que ele execute no INSERT.
- O mesmo trigger compara `CURRENT_USER` ao owner de `private.esvaziar_entidades` e de `public.registrar_entrega_parcial_pedido`. Compartilhar o owner de quarentena com funções expostas pode satisfazer essas exceções por acidente; não conceder EXECUTE genérico à quarentena nem transferir ownership sem isolar essas capacidades.
- O guard de `services/core-api/src/pdv-service.mjs` da base candidata ainda espera os hashes legados das funções de criação, pagamento e lote, e pressupõe `anjolav_pdv_owner` para o helper. Esses pressupostos divergem dos artefatos corrigidos. A alteração coordenada da API e o tratamento de `P4A01`/`P4A02` permanecem necessários; a quarentena é a barreira enquanto isso não é feito.
- A fila offline consulta seu ledger antes da chamada de criação e mantém sua própria impressão digital completa. Se houver ordem criada sem a entrada correspondente no ledger, o novo bloqueio da rotina externa retorna conflito; não se deve inferir sucesso nem inserir um resultado retroativamente sem reconciliação confiável.

- Como contenção na preparação local, a função interna candidata passa a recusar novas vendas com `v_condicao = 'faturado'` por `P4A03` após validar ator e consultar a condição; sem grants ou alteração de triggers. Replays detectados pela função interna podem retornar antes desse guard, mas a função externa candidata os recusa com `P4A01`. As duas funções continuam em quarentena; a API candidata ainda não traduz `P4A03`. O fingerprint completo, a solução definitiva do trigger e a liberação do fluxo permanecem pendentes.
