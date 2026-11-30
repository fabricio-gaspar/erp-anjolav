#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Uso: provision-api-role.sh dev|main /caminho/secrets}"
secrets_directory="${2:?Uso: provision-api-role.sh dev|main /caminho/secrets}"

case "$environment" in
  dev|main) ;;
  *) echo "Ambiente inválido: use dev ou main." >&2; exit 1 ;;
esac

container="anjolav-${environment}-db"
database="anjolav_${environment}"
password_file="${secrets_directory}/api_db_password"
database_url_file="${secrets_directory}/api_database_url"

test -d "$secrets_directory"
test "$(stat -c '%a' "$secrets_directory")" -le 750 || {
  echo "Diretório de secrets precisa ter permissão 0750 ou mais restrita." >&2
  exit 1
}
docker inspect --format '{{.State.Running}}' "$container" | grep -qx true

if [ ! -s "$password_file" ]; then
  umask 077
  openssl rand -hex 48 > "$password_file"
fi
chmod 600 "$password_file"

password="$(tr -d '\n' < "$password_file")"
test "${#password}" -ge 64

docker exec -i "$container" psql -v ON_ERROR_STOP=1 -U anjolav_owner -d "$database" -v api_password="$password" <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anjolav_api_login') THEN
    CREATE ROLE anjolav_api_login LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END
$$;
ALTER ROLE anjolav_api_login PASSWORD :'api_password';
GRANT anjolav_api TO anjolav_api_login;
ALTER ROLE anjolav_api_login SET statement_timeout = '8s';
ALTER ROLE anjolav_api_login SET lock_timeout = '2s';
SQL

umask 077
printf 'postgresql://anjolav_api_login:%s@%s:5432/%s\n' "$password" "$container" "$database" > "$database_url_file"
chmod 600 "$database_url_file"

echo "Papel de API provisionado para ${environment}. Os arquivos de segredo permanecem fora do repositório."
