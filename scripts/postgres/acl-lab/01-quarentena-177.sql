\set ON_ERROR_STOP on
-- QUARENTENA, NÃO É LIBERAÇÃO. NÃO EXECUTADO. Somente cluster e banco isolados.
-- Em psql, antes: SET anjolav.acl_clone_guard = 'CLONE_ISOLADO_SEM_PRODUCAO';
-- O banco precisa chamar-se anjolav_acl_clone_<sufixo>; não renomeie produção.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog;

DO $guard$
BEGIN
  IF current_database() !~ '^anjolav_acl_clone_[a-z0-9_]+$'
     OR current_setting('anjolav.acl_clone_guard', true)
          IS DISTINCT FROM 'CLONE_ISOLADO_SEM_PRODUCAO' THEN
    RAISE EXCEPTION 'Banco ou marcador de clone incorreto; abortado';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anjolav_acl_quarantine') THEN
    RAISE EXCEPTION 'Papel de quarentena já existe; revisar e abortar';
  END IF;
END
$guard$;

CREATE TEMP TABLE acl_expected (
  schema_name text NOT NULL, function_name text NOT NULL,
  identity_args text NOT NULL, definition_md5 text NOT NULL,
  PRIMARY KEY (schema_name,function_name,identity_args)
) ON COMMIT DROP;

-- Snapshot de metadados da origem; NÃO contém dados de negócio.
INSERT INTO acl_expected VALUES
  ('private', 'admin_mfa_satisfied', '_tenant_id uuid', 'f8fd89367a9850a6951b349b1b176fec'),
  ('private', 'aplicar_prazo_emissao_fatura', '', '7f5ea2b8b001d43b54c5017a3459a2c4'),
  ('private', 'assign_and_validate_row_tenant', '', 'fccb2d7a920122cc68cd17edea99fa08'),
  ('private', 'assign_fatura_fiscal_context', '', '77bd387b8c71b657cdc0427da4233080'),
  ('private', 'assign_order_attendant', '', '3273b37f7dd1f2b0450a7e1953726b3f'),
  ('private', 'assign_product_code', '', 'cf583c82dc5593bc82437c85e3bb2867'),
  ('private', 'audit_modulo_permissao_change', '', '6c82c8103196182b5c542a5bb4baf168'),
  ('private', 'audit_whatsapp_delivery_status', '', '634484f0ed17761295c1bb42c729b208'),
  ('private', 'auditar_registro_selecionado', '', 'cfdf6735bfb897aaf51fb03b863114fd'),
  ('private', 'bloquear_fechamento_caixa_pix_pendente', '', '0ed3c6c967de8e9a9f7166782b3676a1'),
  ('private', 'calcular_acrescimo_express_rol', '_ordem_id uuid, _tenant_id uuid, _urgente boolean, _percentual numeric, _desconto numeric', '10adcf3d43fa45f6e2cdd44e1a8a1ba9'),
  ('private', 'can_access_appointment', '_agendamento_id uuid', 'f72f542b7b43c69803d0ddece2a074d0'),
  ('private', 'can_access_area', '_area text', '51c2b66924596bef78f881cd6e087172'),
  ('private', 'can_access_client', '_cliente_id uuid', '6b6d711330ae8b5733a494b5fdafefb2'),
  ('private', 'can_access_contract', '_contrato_id uuid', '48b9484342c06101c068a23b19620d9c'),
  ('private', 'can_access_delivery_evidence', '_object_name text', '6fcb61bf921a69f4307924d9833bca4e'),
  ('private', 'can_access_invoice', '_fatura_id uuid', 'd84deb0f8b25be8dea091a7b0a63fb44'),
  ('private', 'can_access_launch', '_lancamento_id uuid', '8a9f572cede75aecbaf8a08b972fd763'),
  ('private', 'can_access_order', '_ordem_id uuid', '4fe48dd6b5a0e4b267df118dc04b9ea2'),
  ('private', 'can_access_portal_launch', '_lancamento_id uuid', '583285df6ef2b9245661dd6d5b8ae469'),
  ('private', 'can_access_product', '_produto_id uuid', 'f560280b6cb0845520956eb5d4555d04'),
  ('private', 'can_delete_delivery_evidence', '_object_name text', 'ffb6b2036d5ee560683ce6cb2958e510'),
  ('private', 'cash_customer_report', '_area text, _inicio date, _fim date', '3cda43e132f1b1c213a5870ae5ce70f9'),
  ('private', 'confirmar_retirada_agendamento_impl', '_agendamento_id uuid, _status_esperado text', '4e704b83056cae696f3f983b547ec236'),
  ('private', 'contas_pagar_begin', '_tenant uuid, _key text, _operation text, _request jsonb', '7b8105aad53246fc9a17cbe80c3e2933'),
  ('private', 'contas_pagar_finish', '_tenant uuid, _account uuid, _payment uuid, _key text, _operation text, _request jsonb, _result jsonb, _actor uuid', 'e1baf4ed2c37df9c85d0350a2d8ee994'),
  ('private', 'creditar_pontos_fidelidade_ordem', '_ordem_servico_id uuid', '9eca042be691c925abb69c10a2f41842'),
  ('private', 'current_tenant_id', '', 'b89b7ae3e805d8a0df19c4c75f60c2de'),
  ('private', 'definir_acrescimo_express_rol', '', 'adcd9695974362612b66e3fa542efd10'),
  ('private', 'encerrar_contrato_industrial_command', '_contrato_id uuid, _motivo text, _versao_esperada integer, _idempotency_key text', '23534c7e0c4985a09f180099546c1a4e'),
  ('private', 'esvaziar_entidades', '_empresa_id uuid, _entidades text[], _revisao text, _confirmacao text', 'ebfed2e121cd63094fcc0bb1386dd057'),
  ('private', 'excluir_enderecos_selecionados', '_empresa_id uuid, _ids uuid[], _confirmacao text', '363386b8fe2e9c7b0e0b0feef6694583'),
  ('private', 'excluir_registros_manutencao', '_empresa_id uuid, _tipo text, _ids uuid[], _confirmacao text', 'bba17578ccd111d3dcf3f8f2378f7360'),
  ('private', 'guard_active_contract_payment_terms', '', 'a0745d3f097633d2eb0b324fb869c743'),
  ('private', 'guard_customer_price_mode', '', '3ba842ec2ca59389971f909cf40d3198'),
  ('private', 'guard_invoice_charge_after_manual_receipt', '', '03132f4f67ca3983149dc0b4444ba547'),
  ('private', 'guard_pdv_order_terms', '', '61c859d2e79d95547629e380856f6590'),
  ('private', 'guard_pdv_price_snapshot', '', 'c196c1e6f78223dcf7fda5de50a0acdd'),
  ('private', 'has_any_module_access', '_modules text[]', '1e7e54e6e31d05ea1bb45e9c07049cfd'),
  ('private', 'is_platform_admin', '_user_id uuid', 'c342b17acbeee019a82eab52ee2113ac'),
  ('private', 'is_tenant_admin', '_tenant_id uuid', '355147c5fbf91d77052861b9e5475205'),
  ('private', 'is_tenant_admin_member', '_tenant_id uuid', '5b959d6ce6e39324ae99f8678c459690'),
  ('private', 'is_tenant_member', '_tenant_id uuid', 'e6b02d9842d265883fe3f83861f958fb'),
  ('private', 'order_attachment_access', '_path text', '36c184af46367d02858e97c6143782b2'),
  ('private', 'pdv_actor_allowed', '_actor uuid, _tenant uuid, _area text, _modules text[]', 'd3a96eeda8c4a8d5e02e1087e1e64a58'),
  ('private', 'pdv_cash_access_allowed', '', 'b9ab6a6551afd7ac3eb013550e15ea25'),
  ('private', 'pdv_cash_write_allowed', '', '729a86dc19e4c2365d4ef9ac79a2950a'),
  ('private', 'pdv_indexar_cliente', '', '0e482985a384471d16ef50ce63861653'),
  ('private', 'pdv_set_financial_operation', '', '384e165aeba2298045a7dde4f7ab3723'),
  ('private', 'pdv_set_movement_operation', '', '4ceb507384bed799b29e282289c92b69'),
  ('private', 'pdv_set_order_context', '', 'a2c3c0c7c052aa6a0731101f59b92b3b'),
  ('private', 'prevent_client_identity_duplicate', '', '759600df6490e551f4b9f53446a188c3'),
  ('private', 'processar_credito_fidelidade_pagamento', '', '25a424feaa9890ea5f26f4a2444e4d68'),
  ('private', 'purchase_begin', '_tenant uuid, _key text, _operation text, _request jsonb', 'e28d2b4b33aaaf7ab9fcd9cd2533dd5d'),
  ('private', 'recalcular_pagamento_os', '_ordem_servico_id uuid', 'f350b5543cbde09bdfbdb41f36b8d1c6'),
  ('private', 'receivable_charge_links', '', 'b631d91a49c50729698840909292b093'),
  ('private', 'require_purchase_admin', '', 'f36dfd5b0d04a62bfef0279bc78fe19a'),
  ('private', 'require_stock_access', '', '5eabdb5a7a0565c1bcda98963ed256c7'),
  ('private', 'resumo_fidelidade', '_tenant_id uuid, _cliente_id uuid, _ordem_servico_id uuid', '5520f0c773ac293341ca8a852a434604'),
  ('private', 'salvar_contrato_industrial_command', '_contrato_id uuid, _cliente_id uuid, _descricao text, _valor_servico numeric, _data_inicio date, _data_fim date, _periodicidade_fechamento text, _dia_fechamento integer, _dia_vencimento integer, _forma_pagamento text, _autoriza_faturamento boolean, _regras_comerciais text, _observacoes text, _itens jsonb, _versao_esperada integer, _idempotency_key text', '36b6c2610f9895fdd028580634eab68f'),
  ('private', 'set_cash_movement_actor', '', 'b5fbe561080bb8c80e3e23554aaa2c95'),
  ('private', 'sincronizar_acrescimo_express_por_item', '', '262b4f52a5bd0c2527434561203fbc7c'),
  ('private', 'snapshot_pdv_price_table', '', '524ca069bf9825f96c4346e01bc4f2d3'),
  ('private', 'sync_billed_pdv_payment', '', 'f099d291d2c92f08974faa485ac2001e'),
  ('private', 'sync_pdv_launch_status', '', '412005c02c5123c6381c07a4cadcabdf'),
  ('private', 'validar_prazo_apos_emissao', '', '064e90e7f525e4ca525f31ec61c53ce9'),
  ('private', 'validate_delivery_evidence_reference', '', '11b673f9364830b02e08e88ece4f3f0e'),
  ('private', 'verificar_vinculos_selecao', '_empresa_id uuid, _tipo text, _ids uuid[]', '48a99717f3be73b3033b160e731b5e9b'),
  ('private', 'write_audit_event', '', 'a2ba3fc4d974e2885c54527d1473437d'),
  ('public', 'abater_credito_cliente_pdv', '_tenant_id uuid, _cliente_id uuid, _caixa_id uuid, _valor numeric, _motivo text, _idempotency_key text, _ator uuid', '534d7e21a43fb6d009ef69f558947249'),
  ('public', 'abrir_caixa', '_valor_abertura numeric, _identificador_caixa text, _idempotency_key text', '4bcec6b5ee84ab39e4393fb0407edca7'),
  ('public', 'adicionar_credito_cliente_pdv', '_tenant_id uuid, _cliente_id uuid, _caixa_id uuid, _valor numeric, _valor_recebido numeric, _metodo text, _bandeira text, _nsu text, _codigo_autorizacao text, _idempotency_key text, _ator uuid', 'e2ae437473bd963df3dd56465cd56026'),
  ('public', 'adicionar_parada_planejada', '_rota_id uuid, _tipo text, _cliente_id uuid, _ordem_servico_id uuid, _agendamento_id uuid, _janela_inicio time without time zone, _janela_fim time without time zone, _observacoes text, _idempotency_key text', 'fdbbeaabc941b4439dac26036a0c3188'),
  ('public', 'ajustar_estoque_contagem', '_estoque_produto_id uuid, _estoque_local_id uuid, _quantidade_contada numeric, _motivo text, _versao_esperada integer, _idempotency_key text', '71769080cc7a8f638e39d6984b58f7d9'),
  ('public', 'aplicar_credito_cliente_pdv', '_tenant_id uuid, _ordem_servico_id uuid, _caixa_id uuid, _valor numeric, _momento text, _idempotency_key text, _ator uuid', '49e0390d877d5a6361e62b38d6302bda'),
  ('public', 'aplicar_reajuste_produtos_pdv', '_area text, _percentual numeric, _produto_id uuid, _apenas_ativos boolean', '08c697820db6d9bd4aea3ef18e6d2255'),
  ('public', 'aprovar_pedido_compra', '_pedido_id uuid, _versao_esperada integer, _idempotency_key text', 'ed61308e41e633ed89b56210950eaf65'),
  ('public', 'atualizar_folha_aberta', '_folha_id uuid, _versao_observada integer, _campo text, _valor numeric, _idempotency_key text', 'bcaa4f281eb50b7cffe3dd01f1dd5fd3'),
  ('public', 'avancar_etapa_producao', '_ordem_servico_id uuid, _etapa_esperada text, _proxima_etapa text, _funcionario_id uuid, _observacoes text, _dados_formulario jsonb, _itens jsonb', 'e213e937240779c527bc044d6ae9b3a6'),
  ('public', 'cancelar_conta_pagar', '_conta_id uuid, _motivo text, _versao_esperada integer, _idempotency_key text', '431322238631d3b8b081de05997c7f7c'),
  ('public', 'cancelar_fatura', '_fatura_id uuid, _motivo text, _versao_esperada integer, _idempotency_key text', 'cfec250e4cc4676e659af2e741a83d0a'),
  ('public', 'cancelar_folha_aberta', '_folha_id uuid, _versao_observada integer, _motivo text, _idempotency_key text', 'c0a44767a872fa350a68cd2b74b488a9'),
  ('public', 'cancelar_intencao_pagamento_pdv', '_pagamento_id uuid, _status_provedor text', '37211bc007fff2f28a1c40740953d674'),
  ('public', 'cancelar_ordem_servico', '_ordem_servico_id uuid, _motivo text', 'd460c96ff53e11504c4c7af5d2b2ccce'),
  ('public', 'cancelar_pedido_compra', '_pedido_id uuid, _motivo text, _versao_esperada integer, _idempotency_key text', 'b8d6d9a7c5f325402f8dd802cd5041a6'),
  ('public', 'claim_asaas_webhook_events', '_event_id uuid, _tenant_id uuid, _limit integer', 'a111aec9b8716bb43bcb2f0beda50f3e'),
  ('public', 'configurar_capacidade_pdv', '_area text, _limite_carga numeric, _ativo boolean', '031443e9aac3d34ea9089e55dbcb8541'),
  ('public', 'configurar_capacidade_pdv_data', '_area text, _data date, _limite_carga numeric, _ativo boolean', '672de2603c6ba634b26cfdb71b87d5a5'),
  ('public', 'consultar_capacidade_pdv', '_tenant_id uuid, _area text, _data date', '6381980c9acc865e6a0fc9b46a333897'),
  ('public', 'consultar_configuracao_capacidade_pdv_data', '_area text, _data date', '98f8a511a511660afbbd6434cfa0aea1'),
  ('public', 'consultar_credito_cliente_pdv', '_tenant_id uuid, _cliente_id uuid, _ator uuid', '9dc0017c94814fa828ed7a392b8a0482'),
  ('public', 'consultar_dashboard_financeiro', '_inicio date, _fim date, _setor text', '258a7c38b88c54c5685e63e280f2b6cb'),
  ('public', 'consultar_diretorio_caixas_fechados', '_inicio timestamp with time zone, _fim_exclusivo timestamp with time zone, _pagina integer, _tamanho_pagina integer, _busca text, _diferenca text', '1575a5f01b1cc9de4ac8ed7346240373'),
  ('public', 'consultar_diretorio_insumos', '_busca text, _categoria text, _situacao text, _pagina integer, _tamanho integer', 'd98392893255ec1aef78a20e4cc9935a'),
  ('public', 'consultar_diretorio_locais_estoque', '_busca text, _situacao text, _pagina integer, _tamanho integer', 'b915cfb7bdb0c28f700772446d8f6cab'),
  ('public', 'consultar_diretorio_movimentacoes_estoque', '_busca text, _tipo text, _pagina integer, _tamanho integer', 'd077a54a40dd73bf7fe030f8ef3ecb4c'),
  ('public', 'consultar_diretorio_pedidos_compra', '_busca text, _situacao text, _pagina integer, _tamanho integer', '03abec7be5f93f9286e11f755a78dcb3'),
  ('public', 'consultar_fidelidade_pdv', '_ordem_servico_id uuid', 'de66bc56ca81d73aff64a8b931c7bb85'),
  ('public', 'consultar_fidelidade_rol', '_ordem_servico_id uuid', 'c792950f9e7f49f69e6759671e02776f'),
  ('public', 'consultar_ocupacao_posicoes_pdv', '_area text', '2d97dae80a3b2380bee1a92be80b3d7b'),
  ('public', 'consultar_pedido_compra_detalhes', '_pedido_id uuid', 'b4232db15c8f264e8bd3a278d232b123'),
  ('public', 'consultar_posicoes_pdv', '_area text, _somente_ativas boolean', 'e5c6d289a0feb309fc521456b6ab5188'),
  ('public', 'consultar_regras_comerciais_pdv', '_area text', '59a8b5e8a12f6f3fb5c5605704efe6cf'),
  ('public', 'consultar_saldos_local_estoque', '_estoque_local_id uuid, _busca text, _situacao text, _pagina integer, _tamanho integer', '6247fee6f0421c9513915af632f1ba39'),
  ('public', 'consume_portal_rate_limit', '_tenant_id uuid, _code_hash text, _client_hash text, _limit integer, _window_seconds integer', 'b6b204884d088d8ac09100a03be1ee4d'),
  ('public', 'cotar_entrega_edicao_rol', '_ordem_servico_id uuid, _endereco_id uuid', '069721ed2e03a56694a5c627551afd31'),
  ('public', 'criar_lancamento_portal', '_tenant_id uuid, _cliente_id uuid, _observacoes text, _itens jsonb, _idempotency_key text', '7df9fb4910edab9b684a2da9f47b0b77'),
  ('public', 'criar_pedido_atendimento', '_cliente_id uuid, _caixa_id uuid, _data_previsao_entrega date, _urgente boolean, _percentual_urgencia numeric, _valor_desconto numeric, _motorista_id uuid, _veiculo_id uuid, _itens jsonb, _pagamento jsonb, _criado_por uuid, _idempotency_key text, _data_retirada date, _observacoes text, _recebimento_modalidade text, _entrega_modalidade text, _endereco_snapshot jsonb, _permitir_excecao_capacidade boolean', '5052caf67105e9446600f16d817ce732'),
  ('public', 'criar_pedido_atendimento_v2', '_cliente_id uuid, _caixa_id uuid, _data_previsao_entrega date, _urgente boolean, _percentual_urgencia numeric, _valor_desconto numeric, _motorista_id uuid, _veiculo_id uuid, _itens jsonb, _pagamento jsonb, _criado_por uuid, _idempotency_key text, _data_retirada date, _observacoes text, _recebimento_modalidade text, _entrega_modalidade text, _endereco_snapshot jsonb, _taxa_entrega numeric, _permitir_excecao_capacidade boolean', '16015f7da69bace3ad8ee2625ce4b9ae'),
  ('public', 'criar_rota_planejada', '_data date, _motorista_id uuid, _veiculo_id uuid, _km_inicial numeric, _observacoes text, _idempotency_key text, _operacao text', '8aa6b318b5e368ec50fac020326e5d14'),
  ('public', 'criar_venda_pdv', '_cliente_id uuid, _caixa_id uuid, _data_previsao_entrega date, _urgente boolean, _percentual_urgencia numeric, _valor_desconto numeric, _motorista_id uuid, _veiculo_id uuid, _itens jsonb, _pagamento jsonb, _criado_por uuid, _idempotency_key text', 'fcf75e99cf215b1e340a678268145dae'),
  ('public', 'criar_venda_pdv_com_taxa', '_cliente_id uuid, _caixa_id uuid, _data_previsao_entrega date, _urgente boolean, _percentual_urgencia numeric, _valor_desconto numeric, _taxa_entrega numeric, _motorista_id uuid, _veiculo_id uuid, _itens jsonb, _pagamento jsonb, _criado_por uuid, _idempotency_key text', '2d01ded68a5cc4e0d38290323ac4c495'),
  ('public', 'dar_baixa_rol_pdv', '_ordem_servico_id uuid', '832104681a90c872b6f1a3e68c334c14'),
  ('public', 'definir_beneficio_folha', '_folha_id uuid, _versao_folha_observada integer, _beneficio_id uuid, _valor numeric, _idempotency_key text', '9993e466d7edbab6c4eeaa194e8bfc74'),
  ('public', 'devolver_recebimento_compra', '_recebimento_id uuid, _estoque_local_id uuid, _data_devolucao date, _motivo text, _itens jsonb, _versao_esperada integer, _idempotency_key text', 'a3256300910d14c7c9e43b6f900920b0'),
  ('public', 'editar_pagamento_pdv', '_tenant_id uuid, _pagamento_id uuid, _novo_valor numeric, _novo_metodo text, _motivo text, _editado_por uuid', '8ef83a4c057bf7fd328ae823fae17cf3'),
  ('public', 'estornar_credito_cliente_pdv', '_tenant_id uuid, _pagamento_id uuid, _motivo text, _estornado_por uuid', 'ac8273f47061feba67747d4cb87d8744'),
  ('public', 'estornar_pagamento_pdv', '_tenant_id uuid, _pagamento_id uuid, _motivo text, _estornado_por uuid', '4d8db4684a8160c106f481bc92b25aff'),
  ('public', 'excluir_cliente_sem_historico', '_cliente_id uuid', '814c7ca4eca074f254437e2ec2f0a2ab'),
  ('public', 'excluir_posicao_pdv', '_id uuid', '1646e0a9abda7472f0228ba8a8783448'),
  ('public', 'fechar_caixa_auditado', '_caixa_id uuid, _valor_contado_dinheiro numeric, _valor_conferido_pix numeric, _valor_conferido_cartao_credito numeric, _valor_conferido_cartao_debito numeric, _valor_conferido_outros numeric, _observacoes text, _idempotency_key text', '72394865225ac061d91d55a81ae61087'),
  ('public', 'fechar_faturamento_rols', '_area text, _cliente_id uuid, _periodo_inicio date, _periodo_fim date, _lancamento_ids uuid[], _idempotency_key text, _observacao text', 'd117125857ee232cca29f29d295c1c01'),
  ('public', 'fechar_folha_competencia', '_competencia date, _vencimento date, _idempotency_key text', '3ad76f64d257c038545636a1690b267b'),
  ('public', 'finalizar_rota_planejada', '_rota_id uuid, _km_final numeric, _idempotency_key text', 'bf157955fa86b599ecb78e76ca2c0200'),
  ('public', 'gerar_folha_competencia', '_competencia date, _idempotency_key text', '8820fb74d11d1f37eb00beb6e15a5337'),
  ('public', 'get_employee_email_by_login', 'p_login text', '557c6370f39bde41be660a54175d802e'),
  ('public', 'get_fiscal_configs_for_operations', '', 'c59759741d935d30c7f95622f3425c1d'),
  ('public', 'get_funcionario_for_user', '_user_id uuid', 'db1708f2f2f7ade7e6cd35b7980332f5'),
  ('public', 'get_my_access_context', '', '856bc8275cca44fba42a728c930b0726'),
  ('public', 'get_my_security_context', '', '31fc39d704cc5500b588bf0938cd6449'),
  ('public', 'get_my_tenant_context', '', 'cf2e223366c016935f808a534e179799'),
  ('public', 'handle_new_user_role', '', 'c74b33239ca9d85ebb0b1c288db74cec'),
  ('public', 'has_area_access', '_user_id uuid, _area text', '8d8998b66c5f524cc12b3b8aa9190d18'),
  ('public', 'has_role', '_user_id uuid, _role public.app_role', '9c09f1679f1b780e8e3ec046fa13cf11'),
  ('public', 'iniciar_rota_planejada', '_rota_id uuid, _km_inicial numeric, _idempotency_key text', '0027494e412a1092509a8259b26a79c0'),
  ('public', 'listar_capacidades_pdv', '', '99d050b1e42c6747e3148ef4fbda7dc9'),
  ('public', 'obter_previa_refaturamento_industrial', '_fatura_id uuid', '29209d97205cb60ac03a933f6d6bd495'),
  ('public', 'obter_resumo_caixa', '_caixa_id uuid', 'a0bdb0936fc4613041609a57f951155d'),
  ('public', 'permite_alterar_modalidade_rol', '_ordem_servico_id uuid', 'e28882cb92ae3e9785b1f7092cec471f'),
  ('public', 'platform_set_tenant_service_subscription', '_tenant_id uuid, _plan_id uuid, _status text, _actor_id uuid, _actor_tenant_id uuid', 'c475e0d7db0b464b5159918bd1228947'),
  ('public', 'preencher_posicoes_padrao_pdv', '_area text', 'ad49bad36d82e353c4163020e2b10eb1'),
  ('public', 'preparar_documento_nfse', '_fatura_id uuid, _configuracao_fiscal_id uuid, _descricao_servico text, _natureza_operacao text', '9fdd060bf70a4c219a463d5617125db7'),
  ('public', 'processar_fila_producao', '_ordens jsonb, _etapa_esperada text, _proxima_etapa text, _funcionario_id uuid, _recurso text, _ocorrencia text, _nova_previsao date, _idempotency_key text', 'bbd54a4eb62a8bb117390ee4a6b7c4b2'),
  ('public', 'receber_pedido_compra', '_pedido_id uuid, _estoque_local_id uuid, _data_recebimento date, _documento_fornecedor text, _itens jsonb, _versao_esperada integer, _idempotency_key text', '2bdef3690e94b88a1fad54e974063c55'),
  ('public', 'reconciliar_pagamento_pdv', '_asaas_charge_id uuid, _status_provedor text, _confirmado_em timestamp with time zone, _evento text', '5d5c046f24e2c0a105782511fcfa48ea'),
  ('public', 'refaturar_fatura_industrial', '_fatura_cancelada_id uuid, _motivo text, _ajustes jsonb, _idempotency_key text, _revisao text', 'b741207fcda21d93d28c103d5d333a4e'),
  ('public', 'registrar_anexo_ordem', '_ordem_servico_id uuid, _categoria text, _nome_arquivo text, _descricao text, _object_path text', '156611cffb4c5db8ae8c8f6823d5edaf'),
  ('public', 'registrar_entrega_parcial_pedido', '_ordem_servico_id uuid, _itens jsonb, _nome_recebedor text, _documento_recebedor text, _observacoes text, _autorizar_com_saldo boolean, _motivo_autorizacao_saldo text, _funcionario_id uuid, _idempotency_key text', 'd11cd6e3eee00484c926465a888defce'),
  ('public', 'registrar_evento_parada_rota', '_parada_id uuid, _expected_version integer, _tipo text, _motivo text, _reagendada_para timestamp with time zone, _recebedor_nome text, _recebedor_documento text, _foto_comprovante_url text, _assinatura_url text, _entrega_id uuid, _endereco_corrigido jsonb, _idempotency_key text', 'ee98a9a8edf935457dd27f3437bf559f'),
  ('public', 'registrar_intencao_pix_pdv', '_ordem_servico_id uuid, _caixa_id uuid, _asaas_charge_id uuid, _provedor_pagamento_id text, _status_provedor text, _idempotency_key text, _momento text, _criado_por uuid', '324ebfb51e5039edd47de4ef79041e24'),
  ('public', 'registrar_movimentacao_caixa_auditada', '_caixa_id uuid, _tipo text, _valor numeric, _descricao text, _ocorrido_em timestamp with time zone, _responsavel_nome text, _categoria text, _referencia text, _idempotency_key text', '6beedfef76348b8aeaf8d8065b40e1a8'),
  ('public', 'registrar_movimentacao_caixa_auditada_v2', '_caixa_id uuid, _tipo text, _valor numeric, _descricao text, _ocorrido_em timestamp with time zone, _responsavel_nome text, _categoria text, _referencia text, _idempotency_key text, _operation_type public.operation_type', 'ec611914a439256a1a1e651d327d261f'),
  ('public', 'registrar_movimentacao_estoque_local', '_estoque_produto_id uuid, _tipo text, _quantidade numeric, _motivo text, _fornecedor_id uuid, _custo_unitario numeric, _estoque_local_id uuid, _idempotency_key text', 'a28f957713d96c35c32fc9f0e85295ff'),
  ('public', 'registrar_nfse_autorizada', '_tenant_id uuid, _fatura_id uuid, _configuracao_fiscal_id uuid, _idempotency_key text, _numero text, _chave_acesso text, _protocolo text, _xml_storage_path text, _danfse_storage_path text', '6503d1f6698cf2108e9001ef4994dbfb'),
  ('public', 'registrar_nfse_cancelada', '_tenant_id uuid, _fatura_id uuid, _motivo text, _protocolo text', '2bcaa4babbd46f7548b42be5de871f8a'),
  ('public', 'registrar_ocorrencia_producao', '_ordem_ids uuid[], _etapa_esperada text, _funcionario_id uuid, _ocorrencia text, _nova_previsao date, _idempotency_key text', 'f56a18bf503ccf7908804f93e60a8292'),
  ('public', 'registrar_pagamento_conta_pagar', '_conta_id uuid, _valor numeric, _data_pagamento date, _forma_pagamento text, _referencia text, _observacoes text, _versao_esperada integer, _idempotency_key text', '945665e9751874cd6c61e15a913df3da'),
  ('public', 'registrar_pagamento_fatura', '_fatura_id uuid, _caixa_id uuid, _valor numeric, _data_pagamento date, _forma_pagamento text, _referencia text, _observacoes text, _versao_esperada integer, _idempotency_key text', '115fd719476159acd409d7d1fbbf8120'),
  ('public', 'registrar_pagamento_pdv', '_ordem_servico_id uuid, _caixa_id uuid, _metodo text, _valor numeric, _valor_recebido numeric, _parcelas integer, _bandeira text, _nsu text, _codigo_autorizacao text, _momento text, _idempotency_key text, _criado_por uuid', '4db725fe108e77452d80e1c2e18fd802'),
  ('public', 'registrar_pagamentos_pdv_lote', '_ordem_servico_id uuid, _caixa_id uuid, _momento text, _pagamentos jsonb, _idempotency_key text, _criado_por uuid', 'aa9b77fad20000a0486579c70695c1a9'),
  ('public', 'registrar_qualidade_pedido', '_ordem_servico_id uuid, _movimentos jsonb, _funcionario_id uuid, _observacoes text, _nova_previsao date, _idempotency_key text', '33a1168805687a74f29c7d2e806bde2d'),
  ('public', 'reordenar_paradas_rota', '_rota_id uuid, _parada_ids jsonb, _idempotency_key text', 'b626f42fbc574b3c77d04937b8e25ef2'),
  ('public', 'resgatar_pontos_fidelidade_pdv', '_ordem_servico_id uuid, _caixa_id uuid, _pontos integer, _momento text, _idempotency_key text, _criado_por uuid', '2c6e55a3f2d96e73bdcc85289fcf9e41'),
  ('public', 'salvar_beneficio_catalogo', '_nome text, _cor text, _ordem integer, _ativo boolean, _idempotency_key text, _beneficio_id uuid, _versao_observada integer', '9a225c9f178ea546bdc4d5110dd4ff9f'),
  ('public', 'salvar_conta_pagar', '_conta_id uuid, _descricao text, _fornecedor text, _fornecedor_id uuid, _valor numeric, _vencimento date, _categoria text, _categoria_id uuid, _centro_custo_id uuid, _observacoes text, _versao_esperada integer, _idempotency_key text', 'cc8e83fcca02c1d595c4d5b0579e3f75'),
  ('public', 'salvar_estoque_local', '_local_id uuid, _codigo text, _nome text, _descricao text, _ativo boolean, _versao_esperada integer, _idempotency_key text', '91b5a96fead4f5cee004093d219b0870'),
  ('public', 'salvar_pedido_compra', '_pedido_id uuid, _fornecedor_id uuid, _previsao_entrega date, _prazo_pagamento_dias integer, _observacoes text, _itens jsonb, _versao_esperada integer, _idempotency_key text', '614cab80bafa0799e7a432228bc39529'),
  ('public', 'salvar_posicao_pdv', '_id uuid, _area text, _tipo text, _codigo text, _nome_exibicao text, _ordem integer, _ativo boolean', '14514a5b3039dcf76272b425b53cd5c7'),
  ('public', 'salvar_regras_comerciais_pdv', '_area text, _percentual_urgencia numeric, _taxa_entrega_padrao numeric', 'ac1d4567ed0d87b731962a92053ea874'),
  ('public', 'salvar_regras_comerciais_pdv_v2', '_area text, _percentual_urgencia numeric, _modelo_delivery text, _taxa_base_delivery numeric, _taxa_por_km numeric', 'd064cbffa9c27d3c568b0226a6265fa6'),
  ('public', 'set_admin_mfa_requirement', '_enabled boolean', '1ecdabeac5b7523982e2e33a60ca8393'),
  ('public', 'switch_active_tenant', '_tenant_id uuid', 'b206dd915caeb5ca696e7d93d3ac2b0c'),
  ('public', 'transferir_estoque', '_estoque_produto_id uuid, _local_origem_id uuid, _local_destino_id uuid, _quantidade numeric, _motivo text, _idempotency_key text', '92459ee93461b2a75fe3ca10191160cc'),
  ('public', 'validar_tabela_item_rol', '', '783dd56b7b69e52149acf951aeade232'),
  ('storage', 'protect_active_lifecycle_states', '', 'fce9d03398ec222c77feec887c25c384'),
  ('storage', 'reconcile_lifecycle_state', 'target_bucket_id text, policy_changed boolean', '271a57ecfb24df02a5d9100c2a801323'),
  ('storage', 'wake_lifecycle_state', '', '326028b9d567ca2de47e9ecf67a4553b');

DO $preflight$
DECLARE bad bigint;
BEGIN
  -- Exigir conjunto exato, sem extensão e com mesma definição.
  SELECT count(*) INTO bad FROM (
    SELECT n.nspname AS s, p.proname AS f,
           pg_get_function_identity_arguments(p.oid) AS a,
           md5(pg_get_functiondef(p.oid)) AS h
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname IN ('public','private','auth','storage')
      AND p.prokind='f' AND p.prosecdef
    EXCEPT
    SELECT schema_name,function_name,identity_args,definition_md5 FROM acl_expected
  ) unexpected;
  IF bad <> 0 THEN RAISE EXCEPTION 'Função extra ou definição divergente (%)', bad; END IF;
  SELECT count(*) INTO bad FROM (
    SELECT schema_name,function_name,identity_args,definition_md5 FROM acl_expected
    EXCEPT
    SELECT n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),md5(pg_get_functiondef(p.oid))
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef
  ) missing;
  IF bad <> 0 THEN RAISE EXCEPTION 'Função ausente ou definição divergente (%)', bad; END IF;
  SELECT count(*) INTO bad FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  JOIN pg_depend d ON d.classid='pg_proc'::regclass AND d.objid=p.oid
    AND d.refclassid='pg_extension'::regclass AND d.deptype='e'
  WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef;
  IF bad <> 0 THEN RAISE EXCEPTION 'Função pertence a extensão (%)', bad; END IF;
  -- Não adivinhar revogações para papéis já concedidos nem grant options.
  SELECT count(*) INTO bad
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
  WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef
    AND a.grantee <> 0 AND a.grantee <> p.proowner;
  IF bad <> 0 THEN RAISE EXCEPTION 'ACL específica existente exige revisão (%)', bad; END IF;
END
$preflight$;

-- Nenhum LOGIN, SUPERUSER, BYPASSRLS, criação de banco/papel ou replicação.
CREATE ROLE anjolav_acl_quarantine NOLOGIN NOSUPERUSER NOBYPASSRLS
  NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
-- CREATE é exigido para transferência de ownership; revogado na mesma transação.
GRANT CREATE ON SCHEMA public, private, storage TO anjolav_acl_quarantine;

DO $quarantine$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT n.nspname AS s,p.proname AS n,pg_get_function_identity_arguments(p.oid) AS a
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef
    ORDER BY 1,2,3
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM PUBLIC',f.s,f.n,f.a);
    EXECUTE format('ALTER FUNCTION %I.%I(%s) OWNER TO %I',f.s,f.n,f.a,'anjolav_acl_quarantine');
  END LOOP;
END
$quarantine$;

REVOKE CREATE ON SCHEMA public, private, storage FROM anjolav_acl_quarantine;
DO $postflight$
DECLARE bad bigint;
BEGIN
  SELECT count(*) INTO bad FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname IN ('public','private','auth','storage') AND p.prokind='f' AND p.prosecdef
    AND (pg_get_userbyid(p.proowner) <> 'anjolav_acl_quarantine'
         OR EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
                    WHERE a.grantee <> p.proowner));
  IF bad <> 0 THEN RAISE EXCEPTION 'Owner ou ACL residual inesperada (%)', bad; END IF;
  IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member
             WHERE r.rolname='anjolav_acl_quarantine') THEN
    RAISE EXCEPTION 'Papel de quarentena possui membros ou pertence a outro papel';
  END IF;
END
$postflight$;
COMMIT;

