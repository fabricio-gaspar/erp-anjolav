SET LOCAL lock_timeout = '3s';
ALTER TABLE public.funcionarios VALIDATE CONSTRAINT funcionarios_unidade_ativa_tenant_fkey;
ALTER TABLE public.caixa_movimentacoes VALIDATE CONSTRAINT caixa_movimentacoes_sangria_audit_required;
ALTER TABLE public.lancamentos VALIDATE CONSTRAINT lancamentos_operation_type_required;
ALTER TABLE public.faturas VALIDATE CONSTRAINT faturas_operation_type_required;
