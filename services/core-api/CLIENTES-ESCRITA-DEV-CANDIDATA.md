> Atualização: a integração dos formulários reais e das leituras sob RLS está
> descrita em `CLIENTES-ERP-INTEGRACAO-DEV.md`. A gravação permanece bloqueada.

# Clientes e endereços: integração candidata no clone DEV

O serviço `customer-write-service.mjs` prepara leitura para edição, revisão de
semelhantes e gravação de clientes e endereços por HTTP. A sessão autenticada
estabelece claims transacionais; o serviço confere role restrita, contexto,
empresa ativa, módulo `clientes`, área e RLS, além de repetir filtros por
empresa/cliente/classificação. CPF/CNPJ e UF são validados no servidor. A edição
de endereço bloqueia a linha do cliente na transação e vincula o endereço ao
mesmo cliente e empresa. A criação e a edição não oferecem exclusão.

Ambas as flags `ANJOLAV_CUSTOMER_WRITE_ENABLED` e
`VITE_DEV_CUSTOMER_WRITE` estão desativadas por padrão; o frontend exige também
ponte de autenticação DEV local. Leituras e revisão usam SELECT sob RLS quando
os grants e policies necessários estão disponíveis. Mesmo com flags ativas,
**o serviço rejeita gravações**: `TRIGGER_AUDIT_COMPLETE` é falso e as verificações
atuais recusam triggers SECURITY DEFINER. O esquema conhecido tem triggers desse tipo; remover
triggers para passar pelo guard não é solução, pois pode perder indexação e
prevenção de duplicidade. O booleano não é substituto de uma verificação de
fingerprints, owners, dependências e privilégios na operação. Não habilite até
implementar e validar essa proteção no clone.

Os hooks de `useClientes` estão conectados à sessão do `AuthContext` e à API
quando a opção DEV correspondente estiver ativa. O `ProtectedRoute` permite as
rotas de clientes domésticos/industriais após validar o acesso pela API; os
formulários reais de dados e endereço são reutilizados. A gravação continua
bloqueada e as demais abas legadas ainda não foram migradas; as chamadas não
recaem no Supabase. Exclusão de endereço e demais operações não foram migradas.

A evidência recebida sobre SELECT parcial, ausência de SELECT de endereços e
quarentena de `private.can_access_client(uuid)` está documentada junto com os
arquivos de inventário e rascunho de ACL bloqueado em
`scripts/postgres/acl-lab/customer-write-candidate/README.md`. A alternativa
invoker é mais restritiva em alguns casos e ainda não foi validada no clone;
nenhuma policy, função, role ou grant foi aplicada. A revisão de duplicidades usa SELECT direto sob RLS, restrito à área visível,
e não substitui a prevenção concorrente de duplicidade entre áreas.

Antes de qualquer liberação são necessários: resolver ACLs por coluna e função
de policy sem desbloquear a quarentena inadvertidamente; auditar todos os
triggers e seus owners e dependências; comprovar RLS/policies para cada comando,
permissões e isolamento entre empresas e áreas; proteger unicidade de documento,
nome/telefone e endereço principal; revisar concorrência com gravações externas,
edições perdidas, retries e idempotência. Uma resposta HTTP perdida após um
INSERT pode significar que ele ocorreu; não repetir automaticamente. Verificar
compatibilidade das colunas/defaults, transação de linha pai, rollback, UF e
permissões de leitura completas em clone descartável. O nome do banco não prova
isolamento físico. Não utilizar em MAIN nem dados reais.

Nenhum teste, acesso a banco ou VPS, alteração de grants, envio de mensagens ou
publicação foi feito nesta rodada. A verificação de tipos e de sintaxe é estática
e não valida SQL ou comportamento de execução.
