#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Uso: prepare-api-secrets.sh dev|main /caminho/secrets}"
secrets_directory="${2:?Uso: prepare-api-secrets.sh dev|main /caminho/secrets}"
runtime_gid="${ANJOLAV_API_RUNTIME_GID:-1000}"

case "$environment" in
  dev|main) ;;
  *) echo "Ambiente inválido: use dev ou main." >&2; exit 1 ;;
esac

case "$runtime_gid" in
  ''|*[!0-9]*) echo "ANJOLAV_API_RUNTIME_GID precisa ser um GID numérico." >&2; exit 1 ;;
esac

test -d "$secrets_directory"
test "$(stat -c '%a' "$secrets_directory")" -le 750 || {
  echo "Diretório de secrets precisa ter permissão 0750 ou mais restrita." >&2
  exit 1
}

set_runtime_permissions() {
  local path="$1"
  chown root:"$runtime_gid" "$path"
  chmod 640 "$path"
}

create_hex_secret() {
  local path="$1"
  if [ ! -s "$path" ]; then
    umask 077
    openssl rand -hex 48 > "$path"
  fi
  set_runtime_permissions "$path"
}

create_base64_secret() {
  local path="$1"
  if [ ! -s "$path" ]; then
    umask 077
    openssl rand -base64 32 > "$path"
  fi
  set_runtime_permissions "$path"
}

create_hex_secret "${secrets_directory}/api_jwt_access_secret"
create_hex_secret "${secrets_directory}/api_refresh_token_pepper"
create_hex_secret "${secrets_directory}/api_auth_token_pepper"
create_base64_secret "${secrets_directory}/api_mfa_encryption_key"

test -s "${secrets_directory}/api_database_url" || {
  echo "Execute provision-api-role.sh antes de preparar os segredos da API." >&2
  exit 1
}
set_runtime_permissions "${secrets_directory}/api_database_url"

echo "Segredos de API preparados para ${environment}."
