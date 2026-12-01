# Conversão de inventário para provisionamento privado

O [convert-snapshot-manifest.py](convert-snapshot-manifest.py) aceita dois formatos:

1. O manifesto de backup `format: 1` produzido por `scripts/database-recovery/backup.py`, com objetos extraídos em nomes planos de oito dígitos.
2. O inventário copiado informado para DEV: um **array** cujas entradas possuem exatamente `id`, `bucket`, `name`, `version`, `sha256`, `bytes` e `local`.

Em ambos, a saída é um manifesto `{ "version": 2, "objects": [...] }` consumido por `scripts/postgres/provision-private-files.mjs`. Cada objeto inclui `objectVersion`, que o provisionador confere novamente contra `storage.objects.version`. O provisionador ainda aceita manifestos de versão 1, mas neles não é possível conferir a versão do objeto; gere uma versão 2 para novas importações. O conversor não extrai arquivos, não acessa Storage/Supabase, não restaura banco e não grava no object-store.

## Inventário copiado: execução futura em cópia local

Copie previamente o manifesto e as cópias por um procedimento autorizado e confiável, preservando a estrutura relativa sob uma origem privada local. Restaure localmente, em outra instância isolada e sem alterações concorrentes, o banco correspondente à mesma captura. O diretório de preparação deve existir, ser privado e ficar separado da origem; não deve conter arquivos com os nomes de destino.

```sh
python3 scripts/postgres/manifesto-dev/convert-snapshot-manifest.py \
  --snapshot-manifest /caminho/privado/manifest.json \
  --source-dir /caminho/privado/copia-da-origem \
  --original-root /srv/anjolav/migration/storage-private-20261130 \
  --staging-dir /caminho/privado/objetos-preparados \
  --output /caminho/privado/manifesto-provisionador.json \
  --socket /caminho/socket-postgresql \
  --port 5432 --database copia_local --user leitor_local
```

`--original-root` é usado apenas para remover o prefixo de valores **absolutos** de `local`; o código não acessa essa raiz original. Se os valores forem relativos, dispense a opção e faça `--source-dir` corresponder à raiz desses caminhos. Caminhos fora da raiz, `..`, links simbólicos e cópias não privadas são recusados. Para cada objeto selecionado, o conversor cria em `--staging-dir` uma cópia plana, nomeada pelo ID, e escreve esse nome no campo `source` do manifesto. Depois, o provisionador deve receber esse diretório preparado como `--source`.

Para o formato de snapshot anterior, não informe `--staging-dir`: a saída continua apontando para os arquivos numéricos planos de `--source-dir`.

## Validações e limites

- O array deve conter as sete chaves declaradas, IDs UUID canônicos em minúsculas, tamanho inteiro, SHA-256 hexadecimal minúsculo e versão textual ou nula. Os dois buckets privados suportados, seus caminhos e os limites de 8 MiB por arquivo e 5.000 objetos seguem o provisionador.
- Referências, IDs ou caminhos locais duplicados são recusados. O inventário de ambos os buckets na base local deve coincidir integralmente com o manifesto selecionado. Cada ID, bucket, caminho, versão e `metadata.size` é comparado com `storage.objects`; cada cópia selecionada é conferida por tamanho e SHA-256 antes da preparação e novamente durante a cópia. Outros buckets são contabilizados como ignorados.
- Manifesto, cópias e diretórios devem ser privados e pertencer ao usuário efetivo; diretórios e arquivos de origem são abertos sem seguir links simbólicos. Os pais dos diretórios devem ser controlados pelo operador. Nem as cópias preparadas nem o manifesto de saída substituem arquivos existentes.
- A conexão usa apenas socket Unix e uma transação `REPEATABLE READ READ ONLY`. O conversor define `row_security = off` na transação: PostgreSQL interrompe a consulta se RLS filtrar a tabela, pois uma visão parcial não comprova a integridade do inventário. Em uma restauração isolada, use um papel de inventário com acesso integral de leitura a `storage.objects`, sem conceder esse acesso ao papel da API. Se necessário, passe a senha em `ANJOLAV_LOCAL_PG_PASSWORD` por mecanismo privado. Um socket encaminhado ou um filesystem remoto não são detectáveis com segurança: não os utilize.
- A preparação não é atômica como lote. Uma falha pode deixar cópias ou temporários privados no diretório de preparação, sem manifesto; uma nova tentativa recusará destinos existentes. Inspecione-os antes de qualquer limpeza. O provisionador deve conferir novamente a linha e o hash.
- A comparação não prova a origem dos bytes nem que o banco restaurado veio do mesmo dump. A autenticidade e a correspondência entre dump, manifesto e cópias precisam ser comprovadas independentemente. No formato de backup, `db_sha256` é verificado quanto ao formato, mas o dump não é lido. A versão 2 é conferida no provisionamento e, na API, a versão e o tamanho da linha e o hash dos bytes são verificados a cada leitura. Versão nula/vazia bloqueia a leitura; a origem deve mudar a versão quando o conteúdo mudar. O manifesto deve permanecer confiável e sem escritores.

## Provisionamento e leitura em DEV isolado

Após gerar o manifesto e conferir a origem, use o mesmo banco local congelado e o diretório de preparação como `--source`. O `--apply` valida todas as entradas antes de criar objetos; não sobrescreve destinos. Em seguida, execute o mesmo comando com `--verify` para reler e conferir as cópias criadas:

```sh
node scripts/postgres/provision-private-files.mjs --apply \
  --manifest /caminho/privado/manifesto-provisionador.json \
  --source /caminho/privado/objetos-preparados \
  --destination /caminho/privado/object-store-dev \
  --socket /caminho/socket-postgresql --port 5432 \
  --database copia_local --user leitor_local
```

Para um contêiner DEV isolado, há um override opcional em `infrastructure/core-api/compose.files-dev.yaml`: configure `ANJOLAV_DEV_PRIVATE_FILES_DIR` como o diretório absoluto do object-store já provisionado e combine o override com o Compose base. O volume é somente leitura, não cria o diretório no host e precisa pertencer ao UID efetivo da API com modo 0700 ou mais restrito. O override também requer `ANJOLAV_DEV_PRIVATE_FILES_MANIFEST` apontando para o manifesto versão 2 confiável, montado somente para leitura. A leitura fica desativada por padrão mesmo com o volume montado; `ANJOLAV_PRIVATE_FILES_ENABLED=true` só deve ser usado após a validação isolada descrita em `../acl-lab/04-lock-anexos-dev.md`. A configuração recusa `ANJOLAV_APP_ENV=production`; essa variável não comprova que o banco e o host sejam realmente DEV.

Por exemplo, para inspecionar a configuração combinada de DEV, sem iniciar contêineres:

```sh
docker compose --env-file /caminho/privado/core-api-dev.env \
  -f infrastructure/core-api/compose.yaml \
  -f infrastructure/core-api/compose.files-dev.yaml config
```

O arquivo de ambiente deve definir `ANJOLAV_ENV=dev`, `ANJOLAV_APP_ENV=development`, `ANJOLAV_DEV_PRIVATE_FILES_DIR` e `ANJOLAV_DEV_PRIVATE_FILES_MANIFEST`, além dos demais valores exigidos pelo Compose base. A saída de `config` pode conter dados sensíveis da configuração; mantenha-a protegida.

A rota `POST /v1/files/read` aceita Bearer e JSON com `bucket` e `path` e devolve os bytes como download. A função restrita que mantém o `FOR SHARE` está somente preparada para laboratório isolado em `../acl-lab/04-lock-anexos-dev.sql`, ainda sem validação. Não conceda `UPDATE` amplo como atalho; a integração do frontend também ainda é necessária.

Código preparado apenas em `/private/tmp`; não foi executado sobre o inventário real nem testado. O alinhamento acima é com as chaves informadas, condicionado aos tipos, caminhos e regras descritos. Antes de executar com dados reais, revise e valide em ambiente isolado com dados fictícios.
