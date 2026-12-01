# Owners de gatilhos de clientes: revisão estática e proposta bloqueada

A auditoria somente leitura da cópia DEV na VPS identificou sete gatilhos em
`public.clientes`. Quatro funções são SECURITY DEFINER com owner
`anjolav_acl_quarantine`: `private.prevent_client_identity_duplicate()`,
`private.assign_and_validate_row_tenant()`, `private.guard_customer_price_mode()`
e `private.pdv_indexar_cliente()`. Os demais são `clientes_normalize_classification`
e dois gatilhos de atualização temporal (`trg_updated_at_clientes` e
`update_clientes_updated_at`), com funções invoker e owner `postgres`. Os corpos
e dependências ainda precisam de revisão completa antes da aplicação.

O inventário versionado de quarentena aponta, respectivamente, fingerprints
`759600df6490e551f4b9f53446a188c3`, `fccb2d7a920122cc68cd17edea99fa08`,
`3ba842ec2ca59389971f909cf40d3198` e `0e482985a384471d16ef50ce63861653`.
São evidências do inventário anterior, não comprovação de que o banco atual
corresponda a esses corpos, nem de que as dependências sejam seguras. O checkout
contém implementações de duplicidade e índice em migrations; não contém os
corpos atuais completos de atribuição de tenant e proteção de preço. A função de
tenant é compartilhada por outras tabelas: alterar seu owner globalmente pode
conferir acessos imprevistos ou quebrar outras operações. Preço pode ter efeitos
e autorizações ainda não inventariados. Ambos permanecem em quarentena.

`04-inventario-owners-gatilhos.sql` é um inventário somente leitura preparado
para clone descartável: identifica os sete triggers efetivos, funções, owners,
ACL, policies, RLS, índices, FK e dependências catalogadas. Sua execução não foi
feita. A lista de `pg_depend` não encontra necessariamente referências no corpo
PL/pgSQL, SQL dinâmico, triggers indiretos ou permissões herdadas por PUBLIC.
O marcador e o nome do banco são apenas barreiras de erro, não prova de que o
cluster esteja isolado. O inventário de funções em tabela temporária deve ser
ampliado para as funções dos três triggers não identificados.

## Candidatos de menor privilégio

`03-owners-gatilhos-candidatos-bloqueado.sql` contém um desenho executável para
dois novos owners separados, sem login, BYPASSRLS, privilégios administrativos
ou herança. O script aborta antes de qualquer mudança e termina em ROLLBACK;
não foi executado nem substitui triggers existentes. Não remova o bloqueio:
a proposta ainda não verifica o manifesto exato dos sete gatilhos, os corpos,
subfunções, ACLs herdadas, outras policies, índices, restrições e isolamento.
A simples alteração de `TRIGGER_AUDIT_COMPLETE` não é uma validação.

- O owner de duplicidade recebe SELECT das colunas estritamente usadas, sob
  policy específica com tenant ativo, ator e módulo de clientes. Precisa ler
  todas as áreas da empresa para detectar duplicidades: é um acesso mais amplo
  que a RLS da API, e a função só sinaliza conflito genérico. O novo trigger
  verifica tenant, ator, área, módulo e imutabilidade de tenant/id; usa lock de
  transação por empresa/nome. A exposição de existência via erro, os locks,
  duplicidade por CPF/CNPJ e todos os caminhos chamadores exigem revisão.
- O owner de indexação recebe INSERT das quatro colunas do índice, SELECT das
  colunas de filtro e DELETE de tabela, pois o PostgreSQL não tem DELETE por
  coluna. Policies RLS específicas e o corpo restringem tenant, ator, módulo e
  área. O DELETE proposto inclui explicitamente tenant, cliente e área; o corpo
  versionado anterior filtra cliente, sem predicado explícito de tenant. As
  restrições reais de chave/FK e dados legados precisam ser verificadas antes de
  concluir qualquer risco efetivo no banco. Mudança de tenant, id ou classificação
  é recusada. Deve-se verificar a existência prévia de termos em outra área,
  alterações concorrentes, indexação em jobs sem sessão e efeitos de outros
  módulos; o candidato não é equivalente ao trigger genérico existente.

Ambos os candidatos usam nomes novos e um `search_path` fechado. Nenhum EXECUTE
é concedido à API ou ao público, nenhuma role recebe login, associação ou owner
de tabela, e a proposta não altera o owner das funções originais. A efetiva
substituição de gatilho exigiria verificação transacional do manifesto exato e
a revisão das demais ACLs: outras policies permissivas ou privilégios de PUBLIC
podem ampliar o poder dessas roles. Valide também a assinatura/definição e os
privileges de `client_name_key`, `client_phone_key`, `pdv_chaves_cliente`,
`pdv_normalizar_termo`, `auth.uid` e funções de contexto antes de qualquer grant.
Não há comprovação dinâmica dessas garantias nesta entrega.

A API candidata reforça predicados de tenant, módulo e área nos comandos de
cliente/endereço, mas continua desabilitada e com guard interno sempre fechado.
O rascunho não soluciona a policy de endereços dependente de
`private.can_access_client(uuid)`, uniqueness do endereço principal, corridas,
idempotência, histórico de duplicidade ou permissão do `FOR UPDATE` pai. A
alternativa invoker tem diferenças para administrador e falta validar RLS e
recursão. Nenhum desses pontos pode ser contornado com grants amplos, remoção
de triggers, acesso à role de quarentena ou BYPASSRLS.

Antes de liberar: comparar os sete gatilhos exatos e suas funções em clone
isolado; revisar owners, search path, overloads, policies, direitos transitivos,
PUBLIC, ACL de sequência e funções; validar com fixtures fictícias e rollback
integral empresas diferentes, áreas, roles, MFA, concorrência, atualizações de
identidade/classificação, índice e duplicidade, além dos outros fluxos que usam
os triggers globais. Provar que nenhum owner candidato consegue escrever outra
empresa ou acessar outra tabela. Sem testes ou inspeção do clone, o resultado
permanece candidato e não autoriza ativar flags ou grants.
