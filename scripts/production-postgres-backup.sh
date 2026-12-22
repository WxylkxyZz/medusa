#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
# shellcheck source=scripts/production-postgres-backup-common.sh
source "$SCRIPT_DIR/production-postgres-backup-common.sh"

work_dir=""

usage() {
  printf 'Usage: %s\n' "$0" >&2
  printf 'Creates a custom-format PostgreSQL dump from the production Compose postgres service\n' >&2
  printf 'and uploads it with a SHA-256 sidecar to the dedicated private R2 backup bucket.\n' >&2
}

cleanup() {
  local exit_code=$?
  trap - EXIT INT TERM HUP
  if ! cleanup_secure_temp_dir && [[ "$exit_code" -eq 0 ]]; then
    exit_code=1
  fi
  exit "$exit_code"
}

parse_args() {
  case "${1:-}" in
    -h|--help)
      usage
      exit 0
      ;;
    "")
      ;;
    *)
      usage
      exit 2
      ;;
  esac
}

run_backup() {
  require_common_commands
  require_command docker
  require_command aws

  local compose_project="${PRODUCTION_COMPOSE_PROJECT:-b2c-medusa-production}"
  if [[ ! "$compose_project" =~ ^[A-Za-z0-9][A-Za-z0-9_-]*$ ]]; then
    fail "PRODUCTION_COMPOSE_PROJECT contains unsupported characters"
  fi

  require_file "production Compose file" "$PRODUCTION_COMPOSE_FILE"
  require_file "production Compose env file" "$PRODUCTION_ENV_FILE"
  load_backup_r2_config

  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  trap 'exit 129' HUP

  create_secure_temp_dir backup

  local timestamp dump_name dump_file checksum_file object_key checksum_key
  local checksum dump_size checksum_size

  timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
  [[ "$timestamp" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || fail "could not generate a UTC backup timestamp"

  dump_name="medusa-postgres-${timestamp}.dump"
  object_key="${R2_BACKUP_PREFIX}${dump_name}"
  checksum_key="${object_key}.sha256"
  dump_file="$work_dir/$dump_name"
  checksum_file="$work_dir/${dump_name}.sha256"

  log "Creating custom-format PostgreSQL dump from Compose service postgres..."
  if ! docker compose --project-name "$compose_project" \
    -f "$PRODUCTION_COMPOSE_FILE" --env-file "$PRODUCTION_ENV_FILE" \
    exec -T postgres sh -eu -c '
      : "${POSTGRES_DB:?POSTGRES_DB is not set in the postgres container}"
      : "${POSTGRES_USER:?POSTGRES_USER is not set in the postgres container}"
      : "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is not set in the postgres container}"
      export PGPASSWORD="$POSTGRES_PASSWORD"
      exec pg_dump \
        --format=custom \
        --compress=6 \
        --no-password \
        --lock-wait-timeout=60s \
        --username="$POSTGRES_USER" \
        --dbname="$POSTGRES_DB"
    ' >"$dump_file"; then
    fail "pg_dump failed; no backup was uploaded"
  fi

  chmod 600 -- "$dump_file"
  validate_custom_dump_header "$dump_file"

  checksum="$(sha256_of_file "$dump_file")" || fail "could not calculate the dump SHA-256 digest"
  [[ "$checksum" =~ ^[0-9a-f]{64}$ ]] || fail "calculated an invalid SHA-256 digest"

  printf '%s  %s\n' "$checksum" "$dump_name" >"$checksum_file"
  chmod 600 -- "$checksum_file"

  dump_size="$(wc -c <"$dump_file" | tr -d '[:space:]')"
  [[ "$dump_size" =~ ^[1-9][0-9]*$ ]] || fail "pg_dump produced an empty file"

  log "Uploading ${dump_size}-byte dump to s3://${R2_BACKUP_BUCKET}/${object_key}"
  if ! aws_cli s3 cp "$dump_file" "s3://${R2_BACKUP_BUCKET}/${object_key}" \
    --only-show-errors --no-progress; then
    fail "failed to upload PostgreSQL dump to s3://${R2_BACKUP_BUCKET}/${object_key}"
  fi
  verify_remote_object_size "$object_key" "$dump_size"

  checksum_size="$(wc -c <"$checksum_file" | tr -d '[:space:]')"
  if ! aws_cli s3 cp "$checksum_file" "s3://${R2_BACKUP_BUCKET}/${checksum_key}" \
    --only-show-errors --no-progress; then
    fail "failed to upload checksum sidecar; dump is present at s3://${R2_BACKUP_BUCKET}/${object_key} but the backup is incomplete"
  fi
  verify_remote_object_size "$checksum_key" "$checksum_size"

  log "Backup uploaded: s3://${R2_BACKUP_BUCKET}/${object_key} (sha256=${checksum})"
}

main() {
  parse_args "$@"
  run_backup
}

main "$@"
