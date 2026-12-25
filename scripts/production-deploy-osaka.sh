#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
ENV_FILE="${PRODUCTION_ENV_FILE:-$ROOT_DIR/infra/production/.env}"
COMPOSE_FILE="$ROOT_DIR/infra/production/compose.yaml"
STOREFRONT_COMPOSE_FILE="$ROOT_DIR/infra/production/compose.storefront.yaml"
PROJECT_NAME="${PRODUCTION_COMPOSE_PROJECT:-b2c-medusa-production}"
HEALTH_TIMEOUT_SECONDS="${DEPLOY_HEALTH_TIMEOUT_SECONDS:-180}"

fail() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

[[ -r "$ENV_FILE" ]] || fail "env file is not readable: $ENV_FILE"
[[ -r "$COMPOSE_FILE" ]] || fail "Compose file is missing: $COMPOSE_FILE"
[[ -r "$STOREFRONT_COMPOSE_FILE" ]] || fail "Storefront Compose overlay is missing: $STOREFRONT_COMPOSE_FILE"
[[ "$HEALTH_TIMEOUT_SECONDS" =~ ^[1-9][0-9]*$ ]] || fail "DEPLOY_HEALTH_TIMEOUT_SECONDS must be a positive integer"

compose() {
  docker compose --project-name "$PROJECT_NAME" \
    --env-file "$ENV_FILE" \
    -f "$COMPOSE_FILE" "$@"
}

printf '%s\n' 'Checking production env and Compose syntax without rendering secrets...'
command -v node >/dev/null 2>&1 || fail 'Node.js is required to run the production env validator'
node "$ROOT_DIR/infra/production/validate-config.mjs" "$ENV_FILE"
compose config --quiet

image_ref() {
  local key=$1
  local value
  value="$(sed -n "s/^${key}=//p" "$ENV_FILE" | tail -n 1)"
  [[ "$value" =~ ^[a-z0-9][a-z0-9._/-]*@sha256:[0-9a-f]{64}$ ]] || fail "$key is not a valid digest-pinned image reference"
  printf '%s' "$value"
}

verify_repo_digest() {
  local ref=$1
  local expected="${ref##*@}"
  local found
  found="$(docker image inspect "$ref" --format '{{range .RepoDigests}}{{println .}}{{end}}' 2>/dev/null || true)"
  [[ -n "$found" ]] || fail "pulled image has no RepoDigest metadata"
  if ! printf '%s\n' "$found" | grep -Fq "@$expected"; then
    fail "pulled image RepoDigest does not match the pinned digest"
  fi
}

wait_for_container_health() {
  local service=$1
  local deadline=$((SECONDS + HEALTH_TIMEOUT_SECONDS))
  local container_id state
  container_id="$(compose ps -q "$service")"
  [[ -n "$container_id" ]] || fail "$service container was not created"
  while (( SECONDS < deadline )); do
    state="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$container_id" 2>/dev/null || true)"
    case "$state" in
      healthy|running) printf '%s is %s\n' "$service" "$state"; return 0 ;;
      exited|dead) fail "$service stopped before becoming ready" ;;
    esac
    sleep 3
  done
  fail "$service did not become healthy within ${HEALTH_TIMEOUT_SECONDS}s"
}

backend_ref="$(image_ref BACKEND_IMAGE)"
storefront_ref="$(image_ref STOREFRONT_IMAGE)"
printf '%s\n' 'Pulling digest-pinned application and service images...'
compose pull postgres redis migrate backend-server backend-worker caddy
docker pull "$storefront_ref" >/dev/null
verify_repo_digest "$backend_ref"
verify_repo_digest "$storefront_ref"
printf '%s\n' 'Pinned Backend and Storefront RepoDigests verified. Storefront service remains stopped until the key is configured.'

printf '%s\n' 'Starting PostgreSQL and Redis...'
compose up -d postgres redis
wait_for_container_health postgres
wait_for_container_health redis

printf '%s\n' 'Running database migration and starting Backend, Worker and Caddy...'
compose up -d migrate backend-server backend-worker caddy
compose wait migrate >/dev/null
migration_id="$(compose ps -q migrate)"
[[ -n "$migration_id" ]] || fail 'migration container was not found'
migration_state="$(docker inspect --format '{{.State.Status}}' "$migration_id")"
migration_code="$(docker inspect --format '{{.State.ExitCode}}' "$migration_id")"
[[ "$migration_state" == exited && "$migration_code" == 0 ]] || fail 'database migration did not exit successfully'
wait_for_container_health backend-server

printf '%s\n' 'Backend is healthy; Worker and Caddy have been started.'
printf '%s\n' 'Complete site seed/Admin setup and set NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY before starting Storefront.'
printf '%s\n' 'Validate before Storefront startup:'
printf '  node %q %q --with-storefront\n' "$ROOT_DIR/infra/production/validate-config.mjs" "$ENV_FILE"
printf '  docker compose --project-name %q --env-file %q -f %q -f %q config --quiet\n' \
  "$PROJECT_NAME" "$ENV_FILE" "$COMPOSE_FILE" "$STOREFRONT_COMPOSE_FILE"
printf '%s\n' 'Then start Storefront:'
printf '  docker compose --project-name %q --env-file %q -f %q -f %q up -d storefront\n' \
  "$PROJECT_NAME" "$ENV_FILE" "$COMPOSE_FILE" "$STOREFRONT_COMPOSE_FILE"
printf '%s\n' 'This script does not claim HTTPS, checkout, media, email or backup acceptance.'
