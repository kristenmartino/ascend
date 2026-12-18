#!/bin/bash
# Run only on an isolated local Docker Desktop engine. No link, push, reset, or production access.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
unset DOCKER_HOST DOCKER_CONTEXT DOCKER_TLS_VERIFY DOCKER_CERT_PATH SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD SUPABASE_PROJECT_ID SUPABASE_SERVICE_ROLE_KEY SUPABASE_URL DATABASE_URL PGHOST PGPORT PGUSER PGPASSWORD PGSERVICE PGDATABASE PGOPTIONS NODE_OPTIONS NODE_DEBUG NODE_USE_ENV_PROXY HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
export SUPABASE_TELEMETRY_DISABLED=1
command -v docker >/dev/null || { echo "STOP  Docker Desktop is required."; exit 1; }
host=$(docker context inspect desktop-linux --format '{{.Endpoints.docker.Host}}' 2>/dev/null || true)
if [[ "$host" != "unix://$HOME/.docker/run/docker.sock" && "$host" != "unix:///var/run/docker.sock" ]]; then
  echo 'STOP  No recognized local Docker Desktop socket. No checks ran.'
  exit 1
fi
export DOCKER_HOST="$host"
if ! docker info --format '{{.ServerVersion}}' >/dev/null 2>&1; then
  echo 'STOP  This process cannot reach Docker Desktop. Check the engine and run from Terminal.'
  exit 1
fi
echo 'Starting a disposable local Supabase stack. The first run may download images.'

export DOCKER_CONTEXT=desktop-linux
root=$PWD
work=$(mktemp -d /tmp/ascend-network-XXXXXXXX)
project="nettest$(openssl rand -hex 10)"
network=""
started=0
cleanup() {
  if [[ "$started" == 1 ]]; then
    (cd "$work" && supabase stop --project-id "$project" --no-backup) >/dev/null 2>&1 ||
      { echo "Check cleanup for $project"; exit 1; }
  fi
  if [[ -n "$network" ]] && docker network inspect "$network" >/dev/null 2>&1; then
    docker network rm "$network" >/dev/null
  fi
  rm -rf "$work"
}
trap cleanup EXIT
mkdir -p "$work/supabase/migrations"
cp schema.sql "$work/supabase/migrations/20260101000001_schema.sql"
cp career.sql "$work/supabase/migrations/20260101000002_career.sql"
cp database/networking/guards.sql "$work/supabase/migrations/20260101000003_guards.sql"
cd "$work"
port=$((36000 + RANDOM % 9000))
cat > supabase/config.toml <<TOML
project_id = "$project"
[api]
enabled = true
port = $port
schemas = ["public"]
[db]
port = $((port+1))
shadow_port = $((port+2))
major_version = 17
[db.migrations]
enabled = true
[db.seed]
enabled = false
[realtime]
enabled = false
[studio]
enabled = false
[local_smtp]
enabled = false
[storage]
enabled = false
[auth]
enabled = true
site_url = "http://127.0.0.1:$port"
enable_signup = false
[analytics]
enabled = false
[edge_runtime]
enabled = false
TOML
network=$(docker network create --driver bridge --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 "$project")
started=1
# Do not display CLI output. It can contain local keys. Only print diagnostic codes.

supabase start --network-id "$network" >start.log 2>&1 || { echo "Disposable stack startup failed"; exit 1; }
supabase status -o json 2>/dev/null | env -i PATH="$PATH" HOME="$HOME" DOCKER_CONTEXT=desktop-linux node "$root/database/networking/auth-check.mjs" "$port" "$project"
