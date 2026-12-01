# Ensaio agregado com um anexo fictício

Este arquivo estende uma **cópia** do ensaio de autenticação, clientes e
catálogo; os arquivos anteriores permanecem preservados. Não foi executado.

## Requisitos

- O mesmo cluster PostgreSQL 17 descartável e isolado usado para o ensaio
  anterior, com template sanitizado, sem outras conexões, ACLs 01–04 aplicadas
  e funções correspondentes às versões deste checkout. A etapa 04 é conferida
  pela identidade e pelo hash do corpo da função de lock, por seu owner e pela
  RLS de `storage.objects`. Isso não substitui uma auditoria de todas as ACLs.
- Node 24+, dependência `pg` e estes arquivos disponíveis no helper com o
  mesmo socket local. O login administrativo deve ser superusuário apenas do
  cluster descartável; o login da API deve ser distinto, restrito e membro de
  `anjolav_api`. O ensaio cria e remove uma cópia do template; jamais use
  cluster ou socket de produção. Um marcador e um socket não provam isolamento.
- Um diretório **preexistente**, absoluto, local e privado para temporários,
  de propriedade do usuário efetivo do Node, modo 0700 ou mais restrito e sem
  links simbólicos no caminho. Seus diretórios pais devem ser confiáveis. Não
  aponte para o object-store DEV, para dados existentes ou para uma montagem
  remota. O ensaio cria um subdiretório aleatório próprio e arquivos modo 0600.
- Mantenha as variáveis do ensaio anterior (`ANJOLAV_E2E_ISOLATED`,
  `ANJOLAV_E2E_SOCKET`, `ANJOLAV_E2E_PORT`, `ANJOLAV_E2E_TEMPLATE`,
  `ANJOLAV_E2E_ADMIN_USER`, `ANJOLAV_E2E_API_USER` e, se precisas, as senhas)
  já configuradas no helper. A flag de catálogo `true` exercita também o
  cenário aprovado; `false` apenas confirma que o catálogo está indisponível.

## Um comando futuro

No diretório raiz do checkout dentro do helper, substitua o caminho pelo
diretório privado já preparado e execute, quando autorizado:

```sh
ANJOLAV_E2E_TMP_ROOT=/caminho/real/privado \
ANJOLAV_E2E_CATALOG=true \
node --test scripts/postgres/acl-lab/e2e-auth-clientes-catalogo-anexo.mjs
```

Há somente um `test` agregado. Além dos cenários anteriores, ele insere uma
ordem e **uma** linha fictícia em `storage.objects`, cria manifesto versão 2 e
bytes fictícios vinculados pelo `physicalKey` real e usa a API HTTP e a função
real de lock/autorização. Confere leitura autorizada, SHA-256, ausência de
sessão, falta do módulo de ordens e negação a usuário de outra empresa que
possui módulo e área na própria empresa. Em seguida altera os bytes do arquivo
temporário sem mudar o tamanho e exige erro HTTP sem devolver o conteúdo.
O nome termina em `.pdf` por atender ao contrato do caminho; o conteúdo é
fictício e não é um documento PDF real.

O catálogo privado e o object-store do ensaio usam os componentes reais, mas o
manifesto e o arquivo são gerados diretamente pela fixture: o provisionador de
produção não é exercitado. Flags do processo real e dados do template não são
alterados. A fixture suspende triggers apenas na sua transação na cópia do
banco; ela não valida triggers, integridade referencial nem upload/exclusão.
Não cobre a outra categoria de bucket, alteração concorrente de permissão ou
versão, nem corresponde a uma auditoria completa de isolamento.

O encerramento tenta remover o banco copiado e o subdiretório criado, somente
após conferir suas identidades. Isso reverte os efeitos da execução por
descarte, não por um `ROLLBACK` SQL único: há várias transações HTTP. Se houver
interrupção ou falha de limpeza, a cópia e/ou diretório podem permanecer; o
operador deve conferir o alvo antes da remoção manual. O sucesso não valida a
configuração, o bootstrap, o armazenamento ou a API DEV implantados fora do
helper, nem habilita anexos em produção.
