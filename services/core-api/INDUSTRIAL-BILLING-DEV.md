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

As leituras são intencionalmente mais restritivas que as consultas legadas: exigem classificação de cliente industrial e, nas faturas, `operation_type=industrial`; registros históricos sem classificação/operação correspondente podem ficar de fora. A RLS, o ator, a empresa, o módulo e a área industrial são verificados dentro da transação da sessão. RLS ativa, isoladamente, não prova que as políticas do banco reproduzem a autorização pretendida; verifique-as antes de qualquer ativação. Não há cliente frontend nesta entrega.

## Comandos financeiros: bloqueio e trabalho restante

`industrial-billing-commands.mjs` contém minutas de SQL parametrizado na mesma transação da autenticação: lock por chave de idempotência, lock de ROL/fatura/caixa, criação de snapshots e vínculos de ROL, movimentos de caixa, versão financeira e histórico de recebimento. Erro provoca rollback pela infraestrutura transacional existente. A presença dessas minutas **não significa que a emissão ou quitação estejam implementadas e verificadas para uso**: nenhuma é alcançável pela API devido ao bloqueio obrigatório em `requireAuditedWriteBoundary`.

Antes de substituir esse bloqueio por uma solução segura, é necessário, em clone sintético:

1. Recuperar e auditar as regras por cliente e ROL de `private.can_access_client` e `private.can_access_order`, que constam da quarentena e não têm definição neste checkout; implementar verificação independente, sem liberar chamadas privilegiadas antigas. Revisar todas as políticas RLS e suas dependências, inclusive funções invocadas indiretamente.
2. Projetar permissões mínimas específicas para as tabelas e travas necessárias. O legado restringe inserção em `fatura_pagamentos` e alterações no caixa; a API não recebe novos grants aqui. Verificar que SELECT não mascara cobrança externa ou recebimento idempotente por efeito de RLS. Não conceder UPDATE de ordens ou escrita financeira amplamente.
3. Auditar todos os gatilhos e suas funções, inclusive os `SECURITY DEFINER`, seus proprietários e efeitos transitivos (prazos, contexto fiscal, auditoria e movimentos). Não desabilitar gatilhos nem retirar funções da quarentena. Garantir consistência sob edição concorrente dos itens e com criação de cobranças externas.
4. Revisar os comandos e snapshots contra a versão atual das regras, incluindo emissão, repetição de chave, reuso com dados diferentes, concorrência, caixa fechado, pagamentos parciais, cobrança externa, isolamento por empresa e clientes com classificação divergente. Validar atomicidade e permissões com dados exclusivamente fictícios antes de qualquer disponibilização.

Essas pendências são requisitos técnicos de segurança, não uma aprovação extra. Nenhum teste ou consulta a banco foi executado neste trabalho.
