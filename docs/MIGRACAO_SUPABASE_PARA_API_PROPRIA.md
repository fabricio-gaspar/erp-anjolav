# Saída do Supabase para API própria

## Regra de segurança

MAIN não pode ser promovido como plataforma PostgreSQL própria enquanto
`npm run check:postgres-cutover` reportar dependências. O gate é executado no
workflow **Promote dev to main** para impedir uma publicação que deixe telas,
arquivos ou integrações apontando para o provedor anterior.

## Ordem de conversão em DEV

1. **Autenticação e contexto:** frontend consome somente `/v1/auth/*`, com
   refresh HTTP-only, MFA e seleção de empresa servidos pela API própria.
2. **Cadastros simples:** clientes, produtos, fornecedores, agenda e
   configurações passam por endpoints versionados e testes de isolamento por
   empresa.
3. **Operação transacional:** PDV, ROL, caixa, estoque, produção, delivery e
   faturamento usam transações de domínio, idempotência e autorização no
   servidor.
4. **Arquivos:** cada bucket vira contrato de upload/download autenticado em
   armazenamento próprio, com metadados e retenção equivalentes.
5. **Integrações e filas:** cada Edge Function passa a worker/API própria com
   webhook assinado, retry, outbox e credenciais exclusivas por ambiente.
6. **Offline e homologação:** a fila do PDV precisa de idempotência, escopo por
   usuário/empresa e testes de reconciliação antes de liberar o balcão.

## Evidência exigida para a promoção

- check de saída do Supabase sem bloqueios;
- CI verde para o SHA homologado;
- migrações aplicadas e conferidas em `anjolav_dev`;
- smoke tests autenticados em DEV, incluindo isolamento entre empresas e
  operações de PDV/ROL/caixa;
- teste de arquivos e de cada integração habilitada, sempre com credenciais de
  homologação;
- backup de MAIN restaurado em destino isolado e plano de rollback aprovado.

Enquanto algum item faltar, a infraestrutura PostgreSQL e a API podem ser
validadas em DEV, mas a publicação oficial continua na plataforma atual.
