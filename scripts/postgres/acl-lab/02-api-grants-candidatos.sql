\set ON_ERROR_STOP on
-- RASCUNHO BLOQUEADO: o clone não foi inspecionado e este arquivo NÃO libera a API.
-- Os grants abaixo são apenas candidatos: exigem owners definitivos, políticas
-- revisadas e dependências transitivas satisfeitas.
BEGIN;
DO $$
BEGIN
  RAISE EXCEPTION 'BLOQUEADO: inventário do clone e revisão de owners/RLS pendentes';
END
$$;

-- As linhas permanecem comentadas até revisão individual:
--
-- USAGE resolve nomes; conferir ANTES todos os grants herdados e o acesso efetivo.
-- GRANT USAGE ON SCHEMA auth, public, private TO anjolav_api;
--
-- EXECUTE para chamadas diretas do serviço ou políticas de leitura conhecidas.
-- GRANT EXECUTE ON FUNCTION auth.uid() TO anjolav_api;
-- GRANT EXECUTE ON FUNCTION public.get_my_tenant_context() TO anjolav_api;
-- GRANT EXECUTE ON FUNCTION public.get_my_security_context() TO anjolav_api;
-- GRANT EXECUTE ON FUNCTION public.buscar_clientes_pdv(uuid,text,text) TO anjolav_api;
-- GRANT EXECUTE ON FUNCTION private.pdv_normalizar_termo(text) TO anjolav_api;
-- GRANT EXECUTE ON FUNCTION private.current_tenant_id() TO anjolav_api;
-- GRANT EXECUTE ON FUNCTION private.has_any_module_access(text[]) TO anjolav_api;
-- GRANT EXECUTE ON FUNCTION private.can_access_area(text) TO anjolav_api;
-- GRANT EXECUTE ON FUNCTION private.is_tenant_admin(uuid) TO anjolav_api;
--
-- Colunas mencionadas pelo serviço, busca e predicados conhecidos. Confirmar
-- políticas e privilégios no clone antes de aceitar como suficientes.
-- GRANT SELECT (id, nome, cargo, email, avatar_url, departamento, user_id, ativo, tenant_id)
--   ON public.funcionarios TO anjolav_api;
-- GRANT SELECT (id, razao_social, nome_fantasia, cpf_cnpj, telefone, email, tenant_id, ativo, classificacao)
--   ON public.clientes TO anjolav_api;
-- GRANT SELECT (cliente_id, tenant_id, area, chave)
--   ON private.pdv_cliente_termos TO anjolav_api;
--
-- Não concede acesso às tabelas auxiliares ao owner das funções, nem instala
-- políticas especiais; essa é uma lacuna deliberada.
ROLLBACK;

