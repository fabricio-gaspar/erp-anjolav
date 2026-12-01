# Ativos públicos próprios — candidata DEV

Código local, não implantado ou executado. `ANJOLAV_PUBLIC_ASSETS_ENABLED` e `VITE_DEV_PUBLIC_ASSETS` são opt-ins desligados por padrão. A API recusa ativação fora de `development`; a tela independente exige mesma origem e, fora de localhost, `https://dev.anjolav.wfdigital.com.br`. O fluxo de produção e seus contratos permanecem intactos.

O DEV independente mostra a logomarca da empresa e o avatar do operador em telas de busca, diretório e PDV quando houver referências válidas. O cliente baixa a imagem própria com `redirect: error`, sem cookies, e exibe um blob temporário limitado a 2 MiB, liberado ao mudar sessão ou empresa; a CSP do frontend precisa permitir `img-src blob:` sem autorizar origens externas. O avatar da sessão é traduzido **localmente**, sem enviar requisição à origem antiga; a logo é selecionada pela API a partir de `configuracoes_gerais.logo_url`, sob sessão própria, empresa e RLS. As imagens vêm de `GET /v1/public-assets/<id>` na própria origem. O endpoint é propositalmente público: só publique imagens que possam ser acessadas sem login. Ele não lista o catálogo, mas IDs não são segredos e podem ser descobertos. Não use esse mecanismo para documentos, anexos privados ou imagens cuja divulgação seja inadequada.

O endpoint limita a oito leituras simultâneas por processo até a conexão finalizar, sem cota global ou limitação por cliente; o proxy/rede ainda precisa controlar abuso antes de disponibilização. O catálogo só admite `company-assets/<tenant-uuid>/logos/<nome>` e `avatars/<tenant-uuid>/funcionarios/<nome>`, com nomes de um segmento ASCII simples. São aceitos JPEG, PNG e WebP até 2 MiB por imagem, com até 256 MiB/5.000 itens por catálogo. SVG, GIF, outros buckets, caminhos antigos diferentes e URLs com query/fragmento falham fechados. O serviço confere assinatura básica, tamanho e SHA-256 em cada leitura, usa `nosniff`, CSP sandbox e `no-store`; a assinatura não é uma análise completa de imagem nem antivírus. O catálogo e diretório devem ser imutáveis, privados ao UID da API e montados somente leitura. Um administrador que altere catálogo e arquivo juntos continua confiável.

## Importação offline

`scripts/postgres/provision-public-assets-dev.mjs` lê um manifesto de exportação **confiável e congelada**, bytes já copiados para diretório privado e um snapshot PostgreSQL local por socket Unix. Ele não acessa rede ou Supabase e abre transação somente leitura. Exige banco de nome DEV/clone, PostgreSQL 17, papel de leitura sem superusuário/BYPASSRLS e confirma `storage.buckets.public=true`, bucket, path, ID, versão, tamanho e MIME em `storage.objects`; qualquer divergência interrompe a importação. Também confere tamanho, hash e assinatura dos bytes. A comparação de hash prova consistência com o manifesto de entrada, não que ele tenha sido exportado honestamente: revise proveniência, classificação pública, consistência temporal, owner e ausência de dados sensíveis antes de usar. Nome do banco e marcador não provam isolamento.

Formato de entrada (valores fictícios):

```json
{"version":1,"assets":[{"bucket":"company-assets","path":"11111111-1111-4111-8111-111111111111/logos/logo.png","objectId":"22222222-2222-4222-8222-222222222222","objectVersion":"versao-do-snapshot","sizeBytes":123,"sha256":"0000000000000000000000000000000000000000000000000000000000000000","mime":"image/png","source":"copia-1"}]}
```

O arquivo de entrada, seu diretório e o diretório de origem são privados ao usuário e não podem conter links; `source` é apenas o nome de um arquivo plano, sem diretórios. Pais precisam ser controlados pelo operador; como Node não fornece `openat`, o utilitário não defende contra troca concorrente por quem já controla esses diretórios. O destino deve ser um diretório **ainda inexistente** sob pai privado. O catálogo é escrito somente após verificações e commit somente leitura; falha pode deixar diretório novo incompleto, que exige inspeção antes de remoção. Nenhuma fonte/destino existente é substituída.

Com parâmetros preparados **somente em clone ou DEV autorizado**, o comando futuro é:

```sh
ANJOLAV_PUBLIC_ASSET_IMPORT_GUARD=COPIA_DEV_ISOLADA_SEM_PRODUCAO \
node scripts/postgres/provision-public-assets-dev.mjs \
  --manifest /caminho/privado/entrada.json --source /caminho/privado/copias \
  --destination /caminho/privado/novo-catalogo --socket /caminho/privado/socket-pg \
  --port 5432 --database anjolav_acl_clone_sintetico --user leitor_restrito
```

O resultado contém `assets/` e `manifest.json`; precisa estar acessível ao UID da API com permissões privadas e montagens somente leitura. A role de leitura do snapshot precisa ter acesso adequado às duas tabelas de Storage sob as policies do clone; o utilitário não concede privilégios. O utilitário não baixa a cópia nem reescreve registros `logo_url`/`avatar_url`: o frontend e a API traduzem referências legadas apenas para ID próprio e nunca fazem fallback de rede. A origem antiga deve ser configurada explicitamente em `ANJOLAV_PUBLIC_ASSETS_LEGACY_ORIGIN` e `VITE_DEV_PUBLIC_ASSET_LEGACY_ORIGIN`; sua presença é somente para comparação local. Origem, credenciais ou paths antigos nunca são retornados no endpoint de imagem.

## Dependências e limites

- `compose.public-assets-dev.yaml` é override opcional e não é carregado automaticamente. Configure os paths da importação e as flags DEV junto ao restante da topologia; a proposta Caddy encaminha as rotas declaradas e não habilita o ERP incompleto. O snippet neste checkout usa o socket da candidata HTTPS de anexos e, portanto, nessa topologia depende da configuração e do catálogo privado daquela candidata; outro proxy isolado exigiria integração e revisão próprias.
- A leitura da logo requer SELECT em `tenant_id`/`logo_url`, RLS ativa e as funções de contexto auditadas. `scripts/postgres/acl-lab/09-logo-publica-dev.sql` é um candidato restrito de policy/grant, não aplicado; ele falha se o papel já possuir SELECT amplo ou se as pré-condições divergirem. Se faltar grant, RLS ou catálogo, a imagem não é mostrada e não há fallback à origem anterior.
- Configurações administrativas de upload/substituição de logos, hooks de relatórios/ROL e cadastro de funcionários ainda usam contratos legados no frontend principal; esses módulos não são carregados pelo frontend DEV independente. Eles não foram migrados nem habilitados aqui. Não apresente esta entrega como migração de upload, portal público ou substituição global de Storage.
- Antes de habilitar, validar em ambiente descartável: hashes e formatos, bucket privado negado, empresa divergente, URL forjada, permissões/RLS, origens, objeto ausente/adulterado, migração interrompida, isolamento de rede e restauração dos arquivos e manifesto. O backup DEV existente copia `public-assets-staged`; confirme que a localização ativa e o manifesto da nova importação também estejam incluídos e restauráveis antes de usar. Nada disso foi testado ou executado neste patch.
