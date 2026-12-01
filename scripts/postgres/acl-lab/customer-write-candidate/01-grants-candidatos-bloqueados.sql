\set ON_ERROR_STOP on
-- Rascunho para CLUSTER DESCARTÁVEL após auditoria. O bloqueio abaixo é
-- intencional e NÃO deve ser removido apenas para fazer a aplicação funcionar.
-- Requer revisão integral da policy e dependências de can_access_client(uuid),
-- triggers, integridade de duplicidade, principal único e testes isolados.
DO $$ BEGIN RAISE EXCEPTION 'GRANTS BLOQUEADOS: auditoria e validação pendentes'; END $$;
BEGIN;
-- Proposta de SELECT somente nas colunas usadas pelo contrato. Não concede DELETE.
GRANT SELECT (id,tenant_id,ativo,classificacao,tipo_pessoa,cpf_cnpj,razao_social,nome_fantasia,email,telefone,telefone2,contato,inscricao_estadual,inscricao_municipal,regime_tributario,observacoes,tabela_preco_tipo,created_at,updated_at) ON public.clientes TO anjolav_api;
GRANT SELECT (id,tenant_id,cliente_id,tipo,nome,cep,logradouro,numero,complemento,bairro,cidade,uf,pais,latitude,longitude,instrucoes,principal,ativo,created_at,updated_at) ON public.enderecos_clientes TO anjolav_api;
-- Escrita restrita a colunas do contrato; os defaults e triggers também exigem auditoria.
GRANT INSERT (tenant_id,tipo_pessoa,classificacao,cpf_cnpj,razao_social,nome_fantasia,email,telefone,telefone2,contato,inscricao_estadual,inscricao_municipal,regime_tributario,observacoes) ON public.clientes TO anjolav_api;
GRANT UPDATE (tipo_pessoa,cpf_cnpj,razao_social,nome_fantasia,email,telefone,telefone2,contato,inscricao_estadual,inscricao_municipal,regime_tributario,observacoes,updated_at) ON public.clientes TO anjolav_api;
GRANT INSERT (tenant_id,cliente_id,tipo,nome,cep,logradouro,numero,complemento,bairro,cidade,uf,pais,latitude,longitude,principal,instrucoes) ON public.enderecos_clientes TO anjolav_api;
GRANT UPDATE (tipo,nome,cep,logradouro,numero,complemento,bairro,cidade,uf,pais,latitude,longitude,principal,instrucoes,updated_at) ON public.enderecos_clientes TO anjolav_api;
-- NÃO conceder EXECUTE à função em quarentena antes de conferir corpo, owner,
-- dependências, RLS e comportamento para empresa/área. Preferir helper isolado
-- de menor privilégio revisado, com policy aplicável à anjolav_api; uma policy
-- permissiva extra não garante que a policy antiga deixará de ser avaliada.
-- A função de revisão de duplicidades também necessita auditoria e EXECUTE
-- restrito; não concedido neste rascunho. Dependências/índices não estão cobertos.
ROLLBACK; -- Somente inventário/proposta: substituição requer revisão explícita.
