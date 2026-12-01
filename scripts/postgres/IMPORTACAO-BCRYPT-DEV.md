# Importação bcrypt no DEV próprio

O usuário autorizou a migração e informou agregados: 8 de 24 contas têm bcrypt
em formatos suportados; nas oito, e-mail confirmado, identidade de e-mail
única, ausência de MFA legado, funcionário ativo único, conta própria por ID e
e-mail, login coincidente e vínculo ativo. Esses agregados não exibem hashes nem
identidades. O importador reconfirma os critérios por conta no banco de destino;
eles são checagens técnicas, sem nova pergunta de autorização.

## Comportamento

- `--plan` só lê e mostra contagens de elegíveis e pendentes. `--apply` executa
  as mesmas verificações sob bloqueio e copia em uma transação apenas os hashes
  elegíveis diretamente de `auth.users` para `app_auth.accounts`. O processo
  não seleciona nem imprime hash, ID ou endereço. Não há manifesto de pessoas.
- Exige bcrypt `$2a$` estruturalmente válido, custo 04–14, e-mail confirmado e
  coincidente na identidade, ausência de banimento atual, exclusão, SSO e MFA
  legado; funcionário único e ativo, vínculo/empresa ativos, login/e-mail
  coincidentes, sem colisão com outra conta. A conta própria deve estar ativa,
  sem hash, pendente de ativação, sem data de senha e com versão de sessão zero.
  Uma divergência exclui apenas aquela conta; se tabelas/colunas necessárias
  faltarem ou uma operação falhar, toda a transação é revertida.
- Contas importadas recebem o hash, saem de `must_activate`, têm a versão de
  sessão incrementada e seus tokens/sessões pendentes revogados. As outras
  contas permanecem inalteradas. Uma segunda execução não substitui hash algum.
- O login usa `bcryptjs` para verificação e converte o hash para scrypt quando
  a senha for válida, após bloquear e reconferir o hash e a versão da conta.
  Se o restante da transação falhar, o rehash é revertido. Se houver MFA próprio,
  o rehash pode ocorrer antes da conclusão do desafio, mas a sessão exige MFA.
- A migração não usa SMTP nem se conecta ao Supabase. `auth.users` é a tabela
  da cópia local. SMTP e fluxo de frontend preexistentes não foram alterados.

## Requisitos para execução futura

O banco DEV isolado deve ser PostgreSQL 17, com a fundação `app_auth`, cópia
correspondente de `auth.users` (incluindo `encrypted_password`, `email`,
`email_confirmed_at`, `deleted_at`, `banned_until` e `is_sso_user`),
`auth.identities` com `provider` e `identity_data`, e `auth.mfa_factors`.
O operador precisa de acesso aos metadados e às tabelas de origem e destino e
permissão de bloqueio; a API não recebe SELECT em `auth.users.encrypted_password`.
Instale as dependências fixadas no lockfile na imagem da API antes de executá-la.

O comando usa socket Unix, exige o marcador e um nome `anjolav_dev_*` ou
`anjolav_acl_clone_*`. Essas travas não provam isolamento; não use MAIN ou
produção. Trabalhe sem outros clientes, com backup recuperável e sob política
de auditoria que não registre conteúdo de linhas. Não altere guardas para
contornar incompatibilidade. Exemplo para execução futura, não executado agora:

```sh
export ANJOLAV_BCRYPT_IMPORT_GUARD=DEV_ISOLADO_IDENTIDADES_CONFERIDAS
export ANJOLAV_BCRYPT_IMPORT_SOCKET=/caminho/real/do/socket
export ANJOLAV_BCRYPT_IMPORT_PORT=5432
export ANJOLAV_BCRYPT_IMPORT_DATABASE=anjolav_acl_clone_exemplo
export ANJOLAV_BCRYPT_IMPORT_USER=administrador_do_clone
node scripts/postgres/import-auth-bcrypt.mjs --plan
node scripts/postgres/import-auth-bcrypt.mjs --apply
```

Se necessário, forneça `ANJOLAV_BCRYPT_IMPORT_PASSWORD` por canal privado.
O plano não reserva os dados; `--apply` reavalia a seleção dentro da transação.
Uma contagem menor do que os oito informados pode decorrer das verificações
adicionais; não afrouxe condições automaticamente. Verifique metadados sem
imprimir hashes. Auditoria, triggers, logs externos e backups podem registrar
dados sensíveis e estão fora do controle do script.

## Limitações

Bcrypt trunca em 72 bytes. A API recusa entradas com 72 bytes ou mais, e NUL,
para não converter um prefixo ambíguo em senha scrypt. Custos acima de 14 são
recusados e há no máximo duas verificações bcrypt simultâneas por processo;
custos baixos são migrados, mas permanecem fracos até o rehash. A origem e os
backups preservam hashes antigos. A cópia pode estar desatualizada em relação
à última alteração de senha na origem. Compatibilidade, desempenho, concorrência,
permissões e MFA ainda exigem validação real em ambiente isolado.
