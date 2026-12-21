#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
# shellcheck source=scripts/production-postgres-backup-common.sh
source "$SCRIPT_DIR/production-postgres-backup-common.sh"

work_dir=""
container_name=""
volume_name=""
container_created=0
volume_created=0

usage() {
  printf 'Usage: %s [--object-key KEY]\n' "$0" >&2
  printf 'Downloads the latest backup under R2_BACKUP_PREFIX, or KEY, and restores it into\n' >&2
  printf 'a disposable PostgreSQL container with networking disabled. The active production\n' >&2
  printf 'database is never contacted.\n' >&2
}

cleanup() {
  local exit_code=$?
  trap - EXIT INT TERM HUP

  if [[ "$container_created" -eq 1 && -n "$container_name" ]]; then
    docker rm -f "$container_name" >/dev/null 2>&1 || true
  fi

  if [[ "$volume_created" -eq 1 && -n "$volume_name" ]]; then
    if ! docker volume rm "$volume_name" >/dev/null 2>&1; then
      printf 'WARNING: could not remove isolated restore volume: %s\n' "$volume_name" >&2
      if [[ "$exit_code" -eq 0 ]]; then
        exit_code=1
      fi
    fi
  fi

  if ! cleanup_secure_temp_dir && [[ "$exit_code" -eq 0 ]]; then
    exit_code=1
  fi
  exit "$exit_code"
}

parse_args() {
  backup_object_key=""

  while (( $# > 0 )); do
    case "$1" in
      --object-key)
        (( $# >= 2 )) || {
          usage
          exit 2
        }
        backup_object_key=$2
        shift 2
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      *)
        usage
        exit 2
        ;;
    esac
  done
}

run_restore_drill() {
  require_common_commands
  require_command docker
  require_command aws
  require_command sleep

  load_backup_r2_config

  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  trap 'exit 129' HUP

  create_secure_temp_dir restore-drill

  if [[ -z "$backup_object_key" ]]; then
    backup_object_key="$(find_latest_backup_key)" || exit 1
  fi
  validate_backup_object_key "$backup_object_key"

  local dump_name dump_file checksum_file checksum_key
  dump_name="$(basename -- "$backup_object_key")"
  [[ "$dump_name" == *.dump ]] || fail "backup object key must name a .dump file"

  dump_file="$work_dir/$dump_name"
  checksum_file="$work_dir/${dump_name}.sha256"
  checksum_key="${backup_object_key}.sha256"

  log "Downloading backup s3://${R2_BACKUP_BUCKET}/${backup_object_key}"
  if ! aws_cli s3 cp "s3://${R2_BACKUP_BUCKET}/${backup_object_key}" "$dump_file" \
    --only-show-errors --no-progress; then
    fail "failed to download backup object: s3://${R2_BACKUP_BUCKET}/${backup_object_key}"
  fi
  chmod 600 -- "$dump_file"
  [[ -s "$dump_file" ]] || fail "downloaded PostgreSQL dump is empty"

  if ! aws_cli s3 cp "s3://${R2_BACKUP_BUCKET}/${checksum_key}" "$checksum_file" \
    --only-show-errors --no-progress; then
    fail "failed to download checksum sidecar: s3://${R2_BACKUP_BUCKET}/${checksum_key}"
  fi
  chmod 600 -- "$checksum_file"

  verify_backup_checksum "$dump_file" "$checksum_file"
  validate_custom_dump_header "$dump_file"

  local image="${RESTORE_DRILL_POSTGRES_IMAGE:-postgres:16.8-bookworm}"
  [[ "$image" =~ ^[A-Za-z0-9][A-Za-z0-9._/:@-]*$ ]] || fail "RESTORE_DRILL_POSTGRES_IMAGE contains unsupported characters"

  local timestamp random_suffix
  timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
  random_suffix="${work_dir##*.}"
  [[ "$random_suffix" =~ ^[A-Za-z0-9]{6}$ ]] || fail "could not derive a unique restore drill suffix"
  container_name="medusa-restore-drill-${timestamp}-$$-${random_suffix}"
  volume_name="${container_name}-data"

  log "Starting isolated PostgreSQL container ${container_name} (network=none)..."
  if ! docker volume create --label "com.b2c.medusa.restore-drill=true" "$volume_name" >/dev/null; then
    fail "failed to create isolated restore volume"
  fi
  volume_created=1

  if ! docker run --detach --rm \
    --name "$container_name" \
    --network none \
    --label "com.b2c.medusa.restore-drill=true" \
    --mount "type=volume,source=${volume_name},destination=/var/lib/postgresql/data" \
    --env POSTGRES_USER=restore_drill \
    --env POSTGRES_DB=restore_drill \
    --env POSTGRES_HOST_AUTH_METHOD=trust \
    "$image" >/dev/null; then
    fail "failed to start isolated restore container"
  fi
  container_created=1

  local ready_timeout="${RESTORE_DRILL_READY_TIMEOUT:-60}"
  [[ "$ready_timeout" =~ ^[1-9][0-9]*$ ]] || fail "RESTORE_DRILL_READY_TIMEOUT must be a positive integer"

  local elapsed=0 ready=0 running
  while (( elapsed < ready_timeout )); do
    if docker exec "$container_name" pg_isready \
      --username=restore_drill \
      --dbname=restore_drill >/dev/null 2>&1; then
      ready=1
      break
    fi

    running="$(docker inspect -f '{{.State.Running}}' "$container_name" 2>/dev/null || true)"
    [[ "$running" == "true" ]] || fail "isolated restore container exited before becoming ready"

    sleep 1
    elapsed=$((elapsed + 1))
  done
  (( ready == 1 )) || fail "timed out waiting for isolated restore container"

  log "Validating backup archive..."
  if ! docker exec -i "$container_name" pg_restore --list <"$dump_file" >/dev/null; then
    fail "pg_restore could not read the backup archive"
  fi

  log "Restoring backup into isolated database..."
  if ! docker exec -i "$container_name" pg_restore \
    --username=restore_drill \
    --dbname=restore_drill \
    --no-owner \
    --no-privileges \
    --exit-on-error <"$dump_file"; then
    fail "pg_restore failed; isolated restore was not successful"
  fi

  local table_count min_tables verify_sql
  verify_sql="SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%';"
  table_count="$(docker exec "$container_name" psql \
    --username=restore_drill \
    --dbname=restore_drill \
    --no-align \
    --tuples-only \
    --set=ON_ERROR_STOP=1 \
    --command="$verify_sql")" || fail "restore verification query failed"

  table_count="$(printf '%s' "$table_count" | tr -d '[:space:]')"
  [[ "$table_count" =~ ^[0-9]+$ ]] || fail "restore verification returned an invalid user table count"

  min_tables="${RESTORE_DRILL_MIN_TABLES:-1}"
  [[ "$min_tables" =~ ^[0-9]+$ ]] || fail "RESTORE_DRILL_MIN_TABLES must be a non-negative integer"
  (( table_count >= min_tables )) || fail "restore verification found ${table_count} user tables; expected at least ${min_tables}"

  log "Restore drill succeeded for s3://${R2_BACKUP_BUCKET}/${backup_object_key} (user_tables=${table_count})."
}

main() {
  parse_args "$@"
  run_restore_drill
}

main "$@"
