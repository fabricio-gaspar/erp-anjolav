#!/usr/bin/env bash
# DEV privado: banco próprio, cópia datada e API sem portas públicas.
set -Eeuo pipefail
umask 077
base=/srv/anjolav/dev/proprio
repo=/srv/anjolav/dev/repo
snapshot=/srv/anjolav/dev/acl-lab-etapa04-nvFQZu52
network=anjolav_dev_proprio_net
dbcontainer=anjolav-dev-proprio-db
apicontainer=anjolav-dev-proprio-api
test ! -e "$base"
! docker network inspect "$network" >/dev/null 2>&1
! docker inspect "$dbcontainer" >/dev/null 2>&1
! docker inspect "$apicontainer" >/dev/null 2>&1
test -r "$snapshot/roles.sql" && test -r "$snapshot/acl-lab.dump"
install -d -m 700 "$base" "$base/postgres"
openssl rand -hex 32 > "$base/postgres-password"
openssl rand -hex 32 > "$base/api-password"
docker network create --internal "$network" >/dev/null
docker run -d --name "$dbcontainer" --restart unless-stopped --network "$network" --memory 768m --mount "type=bind,source=$base/postgres,target=/var/lib/postgresql/data" --mount "type=bind,source=$base/postgres-password,target=/run/secrets/postgres-password,readonly" -e POSTGRES_PASSWORD_FILE=/run/secrets/postgres-password postgres:17-bookworm >/dev/null
for i in $(seq 1 45); do docker exec "$dbcontainer" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
docker exec "$dbcontainer" pg_isready -U postgres >/dev/null
sed '/^CREATE ROLE postgres;$/d' "$snapshot/roles.sql" | docker exec -i "$dbcontainer" psql -X -q -U postgres -d postgres -v ON_ERROR_STOP=1
docker exec "$dbcontainer" createdb -U postgres anjolav_dev_proprio
docker exec -i "$dbcontainer" pg_restore -U postgres -d anjolav_dev_proprio --exit-on-error < "$snapshot/acl-lab.dump"
printf "CREATE ROLE anjolav_api_login LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '%s'; GRANT anjolav_api TO anjolav_api_login; GRANT CONNECT ON DATABASE anjolav_dev_proprio TO anjolav_api_login;\n" "$(cat "$base/api-password")" | docker exec -i "$dbcontainer" psql -X -q -U postgres -d postgres -v ON_ERROR_STOP=1
{
  printf '%s\n' 'ANJOLAV_APP_ENV=development' 'APP_ORIGIN=https://dev.anjolav.wfdigital.com.br' 'CORS_ORIGINS=https://dev.anjolav.wfdigital.com.br' 'COOKIE_SECURE=true' 'AUTH_TOKEN_DELIVERY=disabled' 'ANJOLAV_CATALOG_READ_ENABLED=false' 'ANJOLAV_PRIVATE_FILES_ENABLED=false' 'DATABASE_SSL=false' 'DB_POOL_MAX=4' 'PORT=8080'
  printf 'DATABASE_URL=postgresql://anjolav_api_login:%s@anjolav-dev-proprio-db:5432/anjolav_dev_proprio\n' "$(cat "$base/api-password")"
  printf 'JWT_ACCESS_SECRET=%s\n' "$(openssl rand -hex 32)"
  printf 'REFRESH_TOKEN_PEPPER=%s\n' "$(openssl rand -hex 32)"
  printf 'AUTH_TOKEN_PEPPER=%s\n' "$(openssl rand -hex 32)"
  printf 'MFA_ENCRYPTION_KEY=%s\n' "$(openssl rand -base64 32)"
} > "$base/api.env"
cd "$repo"
docker build -q -f services/core-api/Dockerfile -t anjolav/core-api:dev-proprio . > "$base/build.log" 2>&1
docker run -d --name "$apicontainer" --restart unless-stopped --network "$network" --memory 256m --read-only --tmpfs /tmp:rw,noexec,nosuid,size=32m --cap-drop ALL --security-opt no-new-privileges --env-file "$base/api.env" anjolav/core-api:dev-proprio >/dev/null
printf '%s\n' 'DEV privado criado; catálogo e anexos continuam desativados até homologação.'
