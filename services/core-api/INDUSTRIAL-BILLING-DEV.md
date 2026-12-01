# Faturamento industrial PostgreSQL: preparação local

Base do código candidato: `eba5805dedc77d565b7a429e38c267808f6e1116`; integrado localmente sobre `db4fa730064b39e328ca010d74d78ae27acba4c2` com alterações existentes preservadas. Nenhuma mudança de banco, VPS ou produção acompanha este trabalho. A opção `ANJOLAV_INDUSTRIAL_BILLING_ENABLED` é `false` por padrão e não é aceita em produção. Mesmo ligada em DEV, a API exige o banco com nome `anjolav_acl_clone_*`; nome não é prova de que os dados são fictícios. Não há integração com Supabase nem alterações de grants ou da quarentena.

A preparação **não está pronta para homologação, deploy ou uso financeiro**. Os comandos de emissão e recebimento sempre retornam 503 antes de ler ou modificar dados financeiros, ainda que a flag esteja ligada. As consultas candidatas também dependem de grants e políticas RLS existentes e não foram conferidas em banco. A configuração padrão mantém todas as rotas indisponíveis.

## Contrato candidato

Todas as rotas são `POST`, exigem bearer token da autenticação própria e corpo JSON. A resposta segue `{ "data": ... }`. Campos desconhecidos são recusados. Datas são `AAAA-MM-DD`; períodos têm no máximo 366 dias; `tenantId` e IDs são UUIDs; páginas começam em 1, `size` varia de 1 a 100. Para uma página vazia após a primeira, `total` é `null`, pois o total não pode ser inferido da página vazia.

- `/v1/industrial-billing/clients`: `tenantId`, `start`, `end`, `page?`, `size?`.
- `/v1/industrial-billing/rolls`: os mesmos campos e `clientId`.
- `/v1/industrial-billing/invoices`: os mesmos campos da consulta de clientes; retorna resumo financeiro, não PDF, NF ou boleto.
- `/v1/industrial-billing/issue`: `tenantId`, `clientId`, `start`, `end`, `launchIds` (1 a 100 IDs distintos), `idempotencyKey`, `notes?`.
- `/v1/industrial-billing/receive`: `tenantId`, `invoiceId`, `cashRegisterId`, `amount` como string decimal com duas casas, `paymentDate`, `paymentMethod`, `expectedVersion`, `idempotencyKey`, `reference?`, `notes?`. A minuta admite recebimento parcial e integral, como o fluxo legado.

As leituras são intencionalmente mais restritivas que as consultas legadas: exigem classificação de cliente industrial e, nas faturas, `operation_type=industrial`; registros históricos sem classificação/operação correspondente podem ficar de fora. A RLS, o ator, a empresa, o módulo e a área industrial são verificados dentro da transação da sessão. RLS ativa, isoladamente, não prova que as políticas do banco reproduzem a autorização pretendida; verifique-as antes de qualquer ativação. Existe uma tela DEV de consulta, descrita em `src/dev/FATURAMENTO-INDUSTRIAL-CONSULTA-DEV.md`.

## Comandos financeiros: bloqueio e trabalho restante

`industrial-billing-commands.mjs` contém minutas de SQL parametrizado na mesma transação da autenticação: lock por chave de idempotência, lock de ROL/fatura/caixa, criação de snapshots e vínculos de ROL, movimentos de caixa, versão financeira e histórico de recebimento. Erro provoca rollback pela infraestrutura transacional existente. A presença dessas minutas **não significa que a emissão ou quitação estejam implementadas e verificadas para uso**: nenhuma é alcançável pela API devido ao bloqueio obrigatório em `requireAuditedWriteBoundary`.

Antes de substituir esse bloqueio por uma solução segura, é necessário, em clone sintético:

1. Recuperar e auditar as regras por cliente e ROL de `private.can_access_client` e `private.can_access_order`, que constam da quarentena e não têm definição neste checkout; implementar verificação independente, sem liberar chamadas privilegiadas antigas. Revisar todas as políticas RLS e suas dependências, inclusive funções invocadas indiretamente.
2. Projetar permissões mínimas específicas para as tabelas e travas necessárias. O legado restringe inserção em `fatura_pagamentos` e alterações no caixa; a API não recebe novos grants aqui. Verificar que SELECT não mascara cobrança externa ou recebimento idempotente por efeito de RLS. Não conceder UPDATE de ordens ou escrita financeira amplamente.
3. Auditar todos os gatilhos e suas funções, inclusive os `SECURITY DEFINER`, seus proprietários e efeitos transitivos (prazos, contexto fiscal, auditoria e movimentos). Não desabilitar gatilhos nem retirar funções da quarentena. Garantir consistência sob edição concorrente dos itens e com criação de cobranças externas.
4. Revisar os comandos e snapshots contra a versão atual das regras, incluindo emissão, repetição de chave, reuso com dados diferentes, concorrência, caixa fechado, pagamentos parciais, cobrança externa, isolamento por empresa e clientes com classificação divergente. Validar atomicidade e permissões com dados exclusivamente fictícios antes de qualquer disponibilização.

Essas pendências são requisitos técnicos de segurança, não uma aprovação extra. Nenhum teste ou consulta a banco foi executado neste trabalho.

## Incremento de escrita em checkout isolado

O candidato em `/private/tmp/anjolav-faturamento-escrita-dev` mantém a barreira `requireAuditedWriteBoundary` incondicional e a flag desligada. O ledger proposto está em `scripts/postgres/acl-lab/faturamento-escrita-dev/`, sem grants ou policies e não aplicado. A sua tabela foi acrescentada à lista de RLS exigida pelos comandos; portanto também falta a própria tabela para que a guarda de escopo possa passar. Nome de banco e marcador não provam isolamento.

A minuta agora serializa cada chave por lock transacional, compara `jsonb` da requisição inteira com tenant, operação e ator vinculados e grava o resultado no mesmo COMMIT da fatura ou do recebimento. Em emissão inclui cliente, período, IDs ordenados e observações; em recebimento inclui fatura, caixa, valor decimal, data, meio, referência, observações e versão esperada. Replay retorna o resultado originalmente gravado após conferência de visibilidade e vínculos atuais. Uma chave legada sem registro completo é recusada; nenhuma recuperação é inferida de campos parciais. O ledger usa uma chave por operação; as constraints existentes de `faturas` e `fatura_pagamentos` também precisam ser conferidas no clone.

A emissão candidata bloqueia lançamentos, ROLs e itens existentes, recusa duplicidade de ROL, valores negativos/inválidos e totais divergentes, e constrói `itens_snapshot` no próprio PostgreSQL para evitar conversão financeira por `Number`/JSON do JavaScript. Exige origem e operação explicitamente industriais; registros antigos com operação nula ou outra origem são recusados, ainda que uma listagem mais ampla possa exibi-los. O recebimento conserva bloqueio de fatura e caixa, cálculo numérico no PostgreSQL, verificação de versão, valor pago, data, duplicidade de chave e cobrança externa. Qualquer falha deve provocar rollback junto com movimento, pagamento e ledger pela transação existente.

Os valores decimais retornados pelos comandos candidatos são strings, para preservar precisão; consumidores ainda precisam se adaptar, pois o contrato JSON legado de recebimento pode trazer números. Itens negativos, com subtotal além de duas casas ou soma diferente do lançamento são recusados, mesmo que uma regra comercial futura permita algum ajuste. A operação resultante da nova fatura precisa estar marcada como industrial após seus triggers; caso contrário a transação é revertida. Essas restrições precisam ser reconciliadas com as regras comerciais reais antes de uso.

**O código ainda não é uma fronteira financeira segura nem está autorizado para uso.** Locks de itens existentes não provam ausência de inserções concorrentes, relações compostas de tenant, integridade das políticas ou visibilidade completa sob RLS. Checar as FKs e a ordem de locks de todos os escritores. A consulta a `asaas_charges` não impede por si só a criação concorrente de cobrança externa e pode ocultar dados por RLS: é preciso estabelecer uma trava compartilhada e cobertura de visibilidade antes de retirar a guarda. Verificar invalidação/revogação simultânea de autorização, acesso individual a cliente/ROL e replay, alteração de vínculo, fluxo de cancelamento/refaturamento, parciais, restrições de arredondamento, permissões de UPDATE exigidas por `FOR UPDATE`, gatilhos e funções/owners transitivos. O ledger armazena payload completo e necessita revisão de privacidade, retenção e políticas próprias. A unicidade só garante proteção entre escritores que participem das constraints/coordenação efetivamente instaladas.

Nenhum SQL foi aplicado, nenhum teste executado e nenhum serviço foi iniciado. A entrega não homologa nem libera emissão ou quitação. O `git diff --check` global nesta fotografia também encontra espaços ao fim de linhas em arquivos de autenticação preexistentes, fora do escopo deste incremento.

## Continuidade em checkout isolado

A contagem por cliente e os motivos exibidos por ROL compartilham uma triagem preliminar, alinhada às restrições conhecidas da minuta de emissão para cliente, operação, situação e valores. Ela não verifica snapshots dos itens, permissões individuais ou concorrência, e não autoriza emissão. A página informa esse limite e valida datas, empresa e paginação antes da consulta. Datas sem ano civil válido são recusadas também pela API.

Testes com dublês verificam entradas inválidas, negação de escopo e o bloqueio incondicional dos comandos antes de SQL financeiro. Eles não executam as consultas em PostgreSQL e não comprovam RLS, triggers, isolamento ou correção dos cálculos. Nenhuma proteção foi removida: emissão e recebimento continuam indisponíveis, a flag continua desligada por padrão e o fluxo legado não foi alterado. Os requisitos de auditoria acima seguem pendentes.
