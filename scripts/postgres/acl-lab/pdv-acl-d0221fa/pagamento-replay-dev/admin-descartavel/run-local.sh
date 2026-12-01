#!/bin/bash
# CÓDIGO PREPARADO, NÃO EXECUTADO: cria somente cluster efêmero local sem TCP.
# Uso e limites no README. Requer artefatos de esquema e roles sintéticos revisados.
set -euo pipefail
umask 077

if [ "$#" -ne 7 ]; then
  echo 'Uso: run-local.sh inventory|permissions|controlled-apply|controlled-rollback|rol-apply|rol-rollback|rol-inventory|apply|rollback|actor-apply|actor-rollback PG17_BIN ROLES_LIST ROLES_SHA256 SCHEMA_CUSTOM SCHEMA_SHA256 OUTPUT_DIR' >&2
  exit 2
fi
mode=$1; pg_bin=$2; roles_file=$3; roles_sha=$4; archive=$5; archive_sha=$6; output_dir=$7
case "$mode" in inventory|permissions|controlled-apply|controlled-rollback|rol-apply|rol-rollback|rol-inventory|apply|rollback|actor-apply|actor-rollback) ;; *) echo 'Modo inválido' >&2; exit 2;; esac
case "$pg_bin:$roles_file:$archive" in /*:/*:/*) ;; *) echo 'Binários e arquivos devem ter caminhos absolutos' >&2; exit 2;; esac
case "$roles_sha$archive_sha" in *[!0-9a-f]*|'') echo 'Hashes devem ser hexadecimais minúsculos' >&2; exit 2;; esac
[ "${#roles_sha}" -eq 64 ] && [ "${#archive_sha}" -eq 64 ] || { echo 'SHA-256 inválido' >&2; exit 2; }
[ -f "$roles_file" ] && [ -f "$archive" ] && [ -d "$output_dir" ] || { echo 'Arquivos/diretório ausentes' >&2; exit 2; }
# Output must resolve inside /private/tmp, never into a workspace or deployment.
output_real=$(cd "$output_dir" && pwd -P)
case "$output_real/" in /private/tmp/*/) ;; *) echo 'OUTPUT_DIR deve estar em /private/tmp' >&2; exit 2;; esac
for tool in postgres initdb pg_ctl createdb psql pg_restore; do
  [ -x "$pg_bin/$tool" ] || { echo "Binário ausente: $tool" >&2; exit 2; }
done
case "$(env -i "$pg_bin/postgres" --version)" in 'postgres (PostgreSQL) 17.'*) ;; *) echo 'Binários devem ser PostgreSQL 17' >&2; exit 2;; esac
if [ "$mode" = controlled-apply ] || [ "$mode" = rol-apply ] || [ "$mode" = rol-rollback ]; then
  [ -x "$pg_bin/pg_dump" ] || { echo 'pg_dump 17 ausente' >&2; exit 2; }
  case "$(env -i "$pg_bin/pg_dump" --version)" in 'pg_dump (PostgreSQL) 17.'*) ;; *) echo 'pg_dump deve ser PostgreSQL 17' >&2; exit 2;; esac
fi
[ "$(shasum -a 256 "$roles_file" | awk '{print $1}')" = "$roles_sha" ] || { echo 'Hash do manifesto de roles divergente' >&2; exit 2; }
[ "$(shasum -a 256 "$archive" | awk '{print $1}')" = "$archive_sha" ] || { echo 'Hash do arquivo de esquema divergente' >&2; exit 2; }
# The role input is a strict data format, not executable SQL or psql commands:
# ROLE <name> LOGIN|NOLOGIN INHERIT|NOINHERIT
# MEMBER <parent> <member> INHERIT|NOINHERIT SET|NOSET
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in ''|'#'*) continue;; esac
  if [[ "$line" =~ ^ROLE\ ([a-z_][a-z0-9_]{0,62})\ (LOGIN|NOLOGIN)\ (INHERIT|NOINHERIT)$ ]]; then
    continue
  elif [[ "$line" =~ ^MEMBER\ ([a-z_][a-z0-9_]{0,62})\ ([a-z_][a-z0-9_]{0,62})\ (INHERIT|NOINHERIT)\ (SET|NOSET)$ ]]; then
    case "${BASH_REMATCH[1]}:${BASH_REMATCH[2]}" in
      anjolav_acl_quarantine:*|*:anjolav_acl_quarantine|anjolav_pdv_owner:*|*:anjolav_pdv_owner)
        echo 'Membership de owner restrito é proibida' >&2; exit 2;;
    esac
    continue
  fi
  echo 'Linha inválida no manifesto de roles' >&2; exit 2
done < "$roles_file"
# User must supply a trusted, audited synthetic custom-format dump. Refuse an
# archive listing data entries; schema-only still cannot make an untrusted dump safe.
archive_listing=$(env -i "$pg_bin/pg_restore" --list "$archive")
if printf '%s\n' "$archive_listing" | LC_ALL=C grep -Eq '(^|[[:space:]])(TABLE DATA|BLOB DATA|BLOBS|SEQUENCE SET|MATERIALIZED VIEW DATA)([[:space:]]|$)'; then
  echo 'Arquivo contém entradas de dados; exige arquivo apenas de esquema sintético' >&2; exit 2
fi
# Avoid restoring extensions, foreign connectivity, event triggers or procedural
# language objects as superuser. A reviewed synthetic schema without these is required.
if printf '%s\n' "$archive_listing" | LC_ALL=C grep -Eq '(^|[[:space:]])(EXTENSION|FOREIGN SERVER|FOREIGN DATA WRAPPER|USER MAPPING|EVENT TRIGGER|PROCEDURAL LANGUAGE|SUBSCRIPTION)([[:space:]]|$)'; then
  echo 'Arquivo contém extensão, conectividade externa, assinatura ou evento não permitido' >&2; exit 2
fi
script_dir=$(cd "$(dirname "$0")" && pwd -P)
# A reviewed manifest is treated only as data; it cannot execute psql or SQL.
audit_params=()
if [ "$mode" != inventory ] && [ "$mode" != permissions ] && [ "$mode" != controlled-apply ] && [ "$mode" != controlled-rollback ] && [ "$mode" != rol-apply ] && [ "$mode" != rol-rollback ] && [ "$mode" != rol-inventory ]; then
  manifest="$script_dir/01-manifesto-auditoria.txt"
  [ -f "$manifest" ] || { echo 'Manifesto de auditoria ausente' >&2; exit 2; }
  seen=' '; count=0
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in ''|'#'*) continue;; esac
    if [[ ! "$line" =~ ^([a-z_]+)\ ([0-9a-f]{64})$ ]]; then echo 'Linha de auditoria inválida' >&2; exit 2; fi
    kind=${BASH_REMATCH[1]}; digest=${BASH_REMATCH[2]}
    case "$kind" in functions|relations|columns|policies|triggers|constraints|indexes|roles|memberships|schemas|default_acls|extensions|dependencies|views|types|operators|sequences) ;; *) echo 'Categoria inválida' >&2; exit 2;; esac
    case "$seen" in *" $kind "*) echo 'Categoria duplicada' >&2; exit 2;; esac
    seen="$seen$kind "; count=$((count+1)); audit_params+=( -v "audit_$kind=$digest" )
  done < "$manifest"
  [ "$count" -eq 17 ] || { echo 'Manifesto vazio ou incompleto; auditoria manual obrigatória' >&2; exit 2; }
fi
lab_root=$(mktemp -d /private/tmp/anjolav-replay-lab.XXXXXXXX)
case "$lab_root" in /private/tmp/anjolav-replay-lab.*) ;; *) echo 'Diretório efêmero inválido' >&2; exit 2;; esac
started=false
cleanup() {
  if [ "$started" = true ]; then
    if ! env -i "$pg_bin/pg_ctl" -D "$lab_root/data" -m immediate -w stop >/dev/null 2>&1; then
      echo "Não foi possível parar o cluster efêmero; diretório preservado: $lab_root" >&2
      return
    fi
  fi
  rm -rf -- "$lab_root"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
# Use immutable private copies; hash again to close the input-change window.
cp "$archive" "$lab_root/schema.dump"
cp "$roles_file" "$lab_root/roles.list"
[ "$(shasum -a 256 "$lab_root/schema.dump" | awk '{print $1}')" = "$archive_sha" ] || { echo 'Cópia do esquema divergente' >&2; exit 2; }
[ "$(shasum -a 256 "$lab_root/roles.list" | awk '{print $1}')" = "$roles_sha" ] || { echo 'Cópia das roles divergente' >&2; exit 2; }
roles_file="$lab_root/roles.list"; archive="$lab_root/schema.dump"
# Conservative textual gate before any server starts. It does not replace
# human review of the trusted dump and may reject safe function definitions.
env -i "$pg_bin/pg_restore" --schema-only --file "$lab_root/schema-review.sql" "$archive"
python3 - "$lab_root/schema-review.sql" <<'PYSCAN'
import pathlib,re,sys
sql=pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')
grant_stmts=re.findall(r'\bGRANT\s+[^;]*\bON\s+SCHEMA\b[^;]*;',sql,re.I|re.S)
restricted=r'\banjolav_(?:acl_quarantine|pdv_owner|context_owner)\b'
for stmt in grant_stmts:
 if re.search(r'\b(?:CREATE|ALL(?:\s+PRIVILEGES)?)\b',stmt,re.I) and re.search(restricted,stmt,re.I):
  raise SystemExit('Esquema concede CREATE a um owner restrito')
if re.search(r'\b(?:ALTER|CREATE)\s+SCHEMA\b[^;]*\b(?:OWNER\s+TO|AUTHORIZATION)\s+"?anjolav_(?:acl_quarantine|pdv_owner|context_owner)"?',sql,re.I|re.S):
 raise SystemExit('Esquema atribui ownership de schema a owner restrito')
PYSCAN
mkdir -m 700 "$lab_root/socket"
env -i "$pg_bin/initdb" -D "$lab_root/data" -U postgres --auth-local=trust --auth-host=reject --encoding=UTF8 --locale=C >/dev/null
started=true
env -i "$pg_bin/pg_ctl" -D "$lab_root/data" -l "$lab_root/server.log" \
 -o "-k $lab_root/socket -p 55432 -c listen_addresses='' -c unix_socket_permissions=0700" -w start >/dev/null
# Strictly generate role DDL from validated identifiers and fixed attributes.
roles_sql="$lab_root/roles.sql"
: > "$roles_sql"
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in ''|'#'*) continue;; esac
  if [[ "$line" =~ ^ROLE\ ([a-z_][a-z0-9_]{0,62})\ (LOGIN|NOLOGIN)\ (INHERIT|NOINHERIT)$ ]]; then
    role=${BASH_REMATCH[1]}; login=${BASH_REMATCH[2]}; inherit=${BASH_REMATCH[3]}
    case "$role" in postgres|pg_*) echo 'Role reservada no manifesto' >&2; exit 2;; esac
    printf 'CREATE ROLE "%s" %s %s NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;\n' "$role" "$login" "$inherit" >> "$roles_sql"
  fi
done < "$roles_file"
while IFS= read -r line || [ -n "$line" ]; do
  if [[ "$line" =~ ^MEMBER\ ([a-z_][a-z0-9_]{0,62})\ ([a-z_][a-z0-9_]{0,62})\ (INHERIT|NOINHERIT)\ (SET|NOSET)$ ]]; then
    parent=${BASH_REMATCH[1]}; member=${BASH_REMATCH[2]}; inherit=${BASH_REMATCH[3]}; setter=${BASH_REMATCH[4]}
    case "$parent:$member" in postgres:*|*:postgres|pg_*:*|*:pg_*) echo 'Membership reservada' >&2; exit 2;; esac
    inherit_bool=false; [ "$inherit" = INHERIT ] && inherit_bool=true
    set_bool=false; [ "$setter" = SET ] && set_bool=true
    printf 'GRANT "%s" TO "%s" WITH ADMIN FALSE, INHERIT %s, SET %s;\n' "$parent" "$member" "$inherit_bool" "$set_bool" >> "$roles_sql"
  fi
done < "$roles_file"
env -i "$pg_bin/psql" -X -h "$lab_root/socket" -p 55432 -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction -f "$roles_sql" >/dev/null
nonce=$(openssl rand -hex 8)
[[ "$nonce" =~ ^[0-9a-f]{16}$ ]] || { echo 'Nonce inválido' >&2; exit 2; }
db="anjolav_replay_lab_$nonce"
env -i "$pg_bin/createdb" -h "$lab_root/socket" -p 55432 -U postgres "$db"
# Archive and role manifests are explicitly local; no host or database URL accepted.
env -i "$pg_bin/pg_restore" --schema-only --exit-on-error -h "$lab_root/socket" -p 55432 -U postgres -d "$db" "$archive"
sysid=$(env -i "$pg_bin/psql" -X -A -t -h "$lab_root/socket" -p 55432 -U postgres -d "$db" -c 'SELECT system_identifier FROM pg_catalog.pg_control_system()')
[[ "$sysid" =~ ^[0-9]+$ ]] || { echo 'Identificador do cluster inválido' >&2; exit 2; }
case "$mode" in
 inventory) sql="$script_dir/00-inventario.sql"; out="$output_real/anjolav-replay-inventario-$nonce.txt";;
 permissions) sql="$script_dir/06-matriz-permissoes.sql"; out="$output_real/anjolav-permissoes-$nonce.txt";;
 controlled-apply) sql="$script_dir/07-aplicar-controlado.sql"; out="$output_real/anjolav-controlado-$nonce.txt";;
 controlled-rollback) sql="$script_dir/08-reverter-controlado.sql"; out="$output_real/anjolav-controlado-reversao-$nonce.txt";;
 rol-apply) sql="$script_dir/../../rol-dev/01-preparar-rol-dev.sql"; out="$output_real/anjolav-rol-$nonce.txt";;
 rol-rollback) sql="$script_dir/../../rol-dev/03-reverter-corpos-rol-dev.sql"; out="$output_real/anjolav-rol-reversao-$nonce.txt";;
 rol-inventory) sql="$script_dir/../../rol-dev/02-inventario-transitivo.sql"; out="$output_real/anjolav-rol-inventario-$nonce.txt";;
 apply) sql="$script_dir/02-aplicar-como-postgres.sql"; out="$output_real/anjolav-replay-aplicacao-$nonce.txt";;
 rollback) sql="$script_dir/03-reverter-como-postgres.sql"; out="$output_real/anjolav-replay-reversao-$nonce.txt";;
 actor-apply) sql="$script_dir/04-ator-conceder.sql"; out="$output_real/anjolav-ator-aplicacao-$nonce.txt";;
 actor-rollback) sql="$script_dir/05-ator-reverter.sql"; out="$output_real/anjolav-ator-reversao-$nonce.txt";;
esac
if [ "$mode" = controlled-apply ] || [ "$mode" = controlled-rollback ] || [ "$mode" = rol-apply ] || [ "$mode" = rol-rollback ]; then
  # All three connections use this newly-created socket and cannot reach a
  # pre-existing database. Do not auto-approve or fabricate a manifest.
  env -i "$pg_bin/psql" -X -h "$lab_root/socket" -p 55432 -U postgres -d "$db" \
   -v ON_ERROR_STOP=1 -v lab_system_id="$sysid" -f "$script_dir/00-inventario.sql" -o "$output_real/anjolav-antes-$nonce.txt"
  env -i "$pg_bin/psql" -X -h "$lab_root/socket" -p 55432 -U postgres -d "$db" \
   -v ON_ERROR_STOP=1 -v lab_system_id="$sysid" -f "$sql" -o "$out"
  env -i "$pg_bin/psql" -X -h "$lab_root/socket" -p 55432 -U postgres -d "$db" \
   -v ON_ERROR_STOP=1 -v lab_system_id="$sysid" -f "$script_dir/00-inventario.sql" -o "$output_real/anjolav-depois-$nonce.txt"
  if [ "$mode" = controlled-apply ] || [ "$mode" = rol-apply ] || [ "$mode" = rol-rollback ]; then
    # Preserve only a schema-only synthetic archive for later lab work.
    dump_label=anjolav-corrigido
    if [ "$mode" = rol-rollback ]; then dump_label=anjolav-rol-revertido; fi
    env -i "$pg_bin/pg_dump" --schema-only --format=custom -h "$lab_root/socket" -p 55432 -U postgres -d "$db" -f "$lab_root/corrigido.dump"
    chmod 600 "$lab_root/corrigido.dump"
    mv "$lab_root/corrigido.dump" "$output_real/$dump_label-$nonce.dump"
    shasum -a 256 "$output_real/$dump_label-$nonce.dump" > "$output_real/$dump_label-$nonce.sha256"
    if [ "$mode" = rol-apply ]; then
      cp "$roles_file" "$lab_root/roles-corrigidas.list"
      if ! LC_ALL=C grep -Eq '^ROLE anjolav_pdv_baixa_owner NOLOGIN NOINHERIT$' "$lab_root/roles-corrigidas.list"; then
        printf '\nROLE anjolav_pdv_baixa_owner NOLOGIN NOINHERIT\n' >> "$lab_root/roles-corrigidas.list"
      fi
      chmod 600 "$lab_root/roles-corrigidas.list"
      mv "$lab_root/roles-corrigidas.list" "$output_real/anjolav-roles-rol-$nonce.list"
      shasum -a 256 "$output_real/anjolav-roles-rol-$nonce.list" > "$output_real/anjolav-roles-rol-$nonce.sha256"
    fi
    echo "Esquema sintético resultante: $output_real/$dump_label-$nonce.dump"
  fi
elif [ "$mode" = rollback ]; then
  env -i "$pg_bin/psql" -X -h "$lab_root/socket" -p 55432 -U postgres -d "$db" \
   -v ON_ERROR_STOP=1 -v lab_system_id="$sysid" "${audit_params[@]}" \
   -c "SET anjolav.replay_admin_rollback='REPLAY_ANTIGO_INSEGURO_CONTINUARA_SEM_EXECUTE'" -f "$sql" -o "$out"
elif [ "$mode" = inventory ] || [ "$mode" = permissions ] || [ "$mode" = rol-inventory ]; then
  env -i "$pg_bin/psql" -X -h "$lab_root/socket" -p 55432 -U postgres -d "$db" \
   -v ON_ERROR_STOP=1 -v lab_system_id="$sysid" -f "$sql" -o "$out"
else
  env -i "$pg_bin/psql" -X -h "$lab_root/socket" -p 55432 -U postgres -d "$db" \
   -v ON_ERROR_STOP=1 -v lab_system_id="$sysid" "${audit_params[@]}" -f "$sql" -o "$out"
fi
echo "Resultado local: $out"
echo 'Cluster efêmero será encerrado e removido; nenhum serviço persistente.'
