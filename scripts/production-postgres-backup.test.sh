#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Hermetic tests for the production PostgreSQL backup and restore-drill scripts.
# The mock docker and aws executables never contact a real daemon, bucket, or network.

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd -P)"
BACKUP_SCRIPT="$SCRIPT_DIR/production-postgres-backup.sh"
RESTORE_SCRIPT="$SCRIPT_DIR/production-postgres-restore-drill.sh"
TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/medusa-backup-tests.XXXXXX")"
chmod 700 "$TEST_ROOT"

cleanup_tests() {
  rm -rf -- "$TEST_ROOT"
}
trap cleanup_tests EXIT

MOCK_BIN="$TEST_ROOT/mock-bin"
mkdir -p "$MOCK_BIN"

cat >"$MOCK_BIN/docker" <<'MOCK_DOCKER'
#!/usr/bin/env bash
set -euo pipefail

{
  printf 'docker'
  for arg in "$@"; do
    printf ' %s' "$arg"
  done
  printf '\n'
} >>"$MOCK_LOG"

command_name="${1:-}"
if [[ "$command_name" == "compose" ]]; then
  if [[ "${MOCK_DOCKER_COMPOSE_FAIL:-0}" == "1" ]]; then
    printf 'mock docker compose failure\n' >&2
    exit 1
  fi
  printf 'PGDMPmock-custom-format-payload\n'
  exit 0
fi

case "$command_name" in
  volume)
    case "${2:-}" in
      create|rm)
        exit 0
        ;;
      *)
        printf 'unsupported mock docker volume operation\n' >&2
        exit 2
        ;;
    esac
    ;;
  run)
    if [[ "${MOCK_DOCKER_RUN_FAIL:-0}" == "1" ]]; then
      printf 'mock docker run failure\n' >&2
      exit 1
    fi
    exit 0
    ;;
  exec)
    shift
    if [[ "${1:-}" == "-i" ]]; then
      shift
    fi
    container_name="${1:-}"
    shift || true
    exec_command="${1:-}"
    shift || true
    case "$exec_command" in
      pg_isready)
        exit 0
        ;;
      pg_restore)
        if [[ "${1:-}" == "--list" ]]; then
          cat >/dev/null
          if [[ "${MOCK_RESTORE_LIST_FAIL:-0}" == "1" ]]; then
            exit 1
          fi
          exit 0
        fi
        cat >/dev/null
        if [[ "${MOCK_RESTORE_FAIL:-0}" == "1" ]]; then
          exit 1
        fi
        exit 0
        ;;
      psql)
        printf '%s\n' "${MOCK_TABLE_COUNT:-5}"
        exit 0
        ;;
      *)
        printf 'unsupported mock docker exec command: %s\n' "$exec_command" >&2
        exit 2
        ;;
    esac
    ;;
  inspect)
    printf '%s\n' "${MOCK_CONTAINER_RUNNING:-true}"
    ;;
  rm)
    exit 0
    ;;
  *)
    printf 'unsupported mock docker command: %s\n' "$command_name" >&2
    exit 2
    ;;
esac
MOCK_DOCKER

cat >"$MOCK_BIN/aws" <<'MOCK_AWS'
#!/usr/bin/env bash
set -euo pipefail

{
  printf 'aws'
  for arg in "$@"; do
    printf ' %s' "$arg"
  done
  printf '\n'
} >>"$MOCK_LOG"

while (( $# > 0 )); do
  case "$1" in
    --endpoint-url|--region)
      shift 2
      ;;
    *)
      break
      ;;
  esac
done

service="${1:-}"
shift || true

case "$service" in
  s3)
    subcommand="${1:-}"
    shift || true
    if [[ "$subcommand" != "cp" ]]; then
      printf 'unsupported mock aws s3 operation: %s\n' "$subcommand" >&2
      exit 2
    fi

    src="${1:-}"
    dst="${2:-}"
    if [[ "${MOCK_AWS_CP_FAIL:-0}" == "1" ]]; then
      printf 'mock aws s3 cp failure\n' >&2
      exit 1
    fi

    if [[ "$src" == s3://* ]]; then
      rel="${src#s3://}"
      key="${rel#*/}"
      source_path="$MOCK_BUCKET_DIR/$key"
      if [[ ! -f "$source_path" ]]; then
        printf 'mock missing object: %s\n' "$key" >&2
        exit 1
      fi
      mkdir -p "$(dirname -- "$dst")"
      cp -- "$source_path" "$dst"
    elif [[ "$dst" == s3://* ]]; then
      rel="${dst#s3://}"
      key="${rel#*/}"
      destination_path="$MOCK_BUCKET_DIR/$key"
      mkdir -p "$(dirname -- "$destination_path")"
      cp -- "$src" "$destination_path"
    else
      printf 'mock aws s3 cp requires an s3 URL\n' >&2
      exit 2
    fi
    ;;
  s3api)
    subcommand="${1:-}"
    shift || true
    case "$subcommand" in
      head-object)
        key=""
        while (( $# > 0 )); do
          case "$1" in
            --bucket|--key|--query|--output)
              if [[ "$1" == "--key" ]]; then
                key="${2:-}"
              fi
              shift 2
              ;;
            *)
              shift
              ;;
          esac
        done
        if [[ -z "$key" || ! -f "$MOCK_BUCKET_DIR/$key" ]]; then
          printf 'mock head-object missing key: %s\n' "$key" >&2
          exit 1
        fi
        wc -c <"$MOCK_BUCKET_DIR/$key" | tr -d '[:space:]'
        ;;
      list-objects-v2)
        prefix=""
        while (( $# > 0 )); do
          case "$1" in
            --prefix)
              prefix="${2:-}"
              shift 2
              ;;
            --bucket|--query|--output)
              shift 2
              ;;
            *)
              shift
              ;;
          esac
        done
        if [[ -d "$MOCK_BUCKET_DIR/$prefix" ]]; then
          find "$MOCK_BUCKET_DIR/$prefix" -type f -name '*.dump' -print0 |
            while IFS= read -r -d '' file; do
              rel="${file#"$MOCK_BUCKET_DIR"/}"
              base="${rel##*/}"
              last_modified="2026-12-21T00:00:00Z"
              if [[ "$base" =~ medusa-postgres-([0-9]{4})([0-9]{2})([0-9]{2})T([0-9]{2})([0-9]{2})([0-9]{2})Z\.dump$ ]]; then
                last_modified="${BASH_REMATCH[1]}-${BASH_REMATCH[2]}-${BASH_REMATCH[3]}T${BASH_REMATCH[4]}:${BASH_REMATCH[5]}:${BASH_REMATCH[6]}Z"
              fi
              printf '%s\t%s\n' "$rel" "$last_modified"
            done
        fi
        ;;
      *)
        printf 'unsupported mock aws s3api operation: %s\n' "$subcommand" >&2
        exit 2
        ;;
    esac
    ;;
  *)
    printf 'unsupported mock aws service: %s\n' "$service" >&2
    exit 2
    ;;
esac
MOCK_AWS

chmod 700 "$MOCK_BIN/docker" "$MOCK_BIN/aws"

new_case() {
  local name=$1
  local dir="$TEST_ROOT/$name"
  mkdir -p "$dir/tmp" "$dir/bucket"
  chmod 700 "$dir/tmp" "$dir/bucket"
  printf '%s' "$dir"
}

make_compose_files() {
  local dir=$1
  : >"$dir/compose.yaml"
  : >"$dir/.env"
  chmod 600 "$dir/compose.yaml" "$dir/.env"
}

seed_backup() {
  local dir=$1
  local key=$2
  local content=$3
  local path="$dir/bucket/$key"

  mkdir -p "$(dirname -- "$path")"
  printf '%s' "$content" >"$path"

  local digest
  digest="$(sha256sum -- "$path" | awk '{print $1}')"
  printf '%s  %s\n' "$digest" "${key##*/}" >"$path.sha256"
}

run_backup() {
  local case_dir=$1
  shift
  local extra_env=()
  while (( $# > 0 )) && [[ "$1" == *=* ]]; do
    extra_env+=("$1")
    shift
  done

  env -i \
    PATH="$MOCK_BIN:/usr/bin:/bin" \
    HOME="$case_dir" \
    TMPDIR="$case_dir/tmp" \
    LANG=C \
    LC_ALL=C \
    PRODUCTION_COMPOSE_FILE="$case_dir/compose.yaml" \
    PRODUCTION_ENV_FILE="$case_dir/.env" \
    R2_BACKUP_ENDPOINT="https://r2.test.invalid" \
    R2_BACKUP_BUCKET="medusa-postgres-backups" \
    R2_BACKUP_ACCESS_KEY_ID="backup-access-key" \
    R2_BACKUP_SECRET_ACCESS_KEY="backup-secret-value" \
    R2_BACKUP_PREFIX="postgres/" \
    MOCK_LOG="$case_dir/mock.log" \
    MOCK_BUCKET_DIR="$case_dir/bucket" \
    "${extra_env[@]}" \
    bash "$BACKUP_SCRIPT" "$@"
}

run_restore() {
  local case_dir=$1
  shift
  local extra_env=()
  while (( $# > 0 )) && [[ "$1" == *=* ]]; do
    extra_env+=("$1")
    shift
  done

  env -i \
    PATH="$MOCK_BIN:/usr/bin:/bin" \
    HOME="$case_dir" \
    TMPDIR="$case_dir/tmp" \
    LANG=C \
    LC_ALL=C \
    PRODUCTION_COMPOSE_FILE="$case_dir/does-not-exist.yaml" \
    PRODUCTION_ENV_FILE="$case_dir/does-not-exist.env" \
    R2_BACKUP_ENDPOINT="https://r2.test.invalid" \
    R2_BACKUP_BUCKET="medusa-postgres-backups" \
    R2_BACKUP_ACCESS_KEY_ID="backup-access-key" \
    R2_BACKUP_SECRET_ACCESS_KEY="backup-secret-value" \
    R2_BACKUP_PREFIX="postgres/" \
    MOCK_LOG="$case_dir/mock.log" \
    MOCK_BUCKET_DIR="$case_dir/bucket" \
    "${extra_env[@]}" \
    bash "$RESTORE_SCRIPT" "$@"
}

assert_eq() {
  local expected=$1
  local actual=$2
  local message=${3:-value}
  if [[ "$expected" != "$actual" ]]; then
    printf 'ASSERT FAILED: %s: expected %q, got %q\n' "$message" "$expected" "$actual" >&2
    return 1
  fi
}

assert_nonzero() {
  local actual=$1
  local message=${2:-exit status}
  if [[ "$actual" == "0" ]]; then
    printf 'ASSERT FAILED: %s was unexpectedly zero\n' "$message" >&2
    return 1
  fi
}

assert_file_exists() {
  local path=$1
  if [[ ! -f "$path" ]]; then
    printf 'ASSERT FAILED: expected file does not exist: %s\n' "$path" >&2
    return 1
  fi
}

assert_file_contains() {
  local path=$1
  local needle=$2
  if [[ ! -f "$path" ]] || ! grep -Fq -- "$needle" "$path"; then
    printf 'ASSERT FAILED: %s does not contain %q\n' "$path" "$needle" >&2
    if [[ -f "$path" ]]; then
      sed -n '1,160p' "$path" >&2 || true
    fi
    return 1
  fi
}

assert_file_not_contains() {
  local path=$1
  local needle=$2
  if [[ -f "$path" ]] && grep -Fq -- "$needle" "$path"; then
    printf 'ASSERT FAILED: %s unexpectedly contains %q\n' "$path" "$needle" >&2
    sed -n '1,160p' "$path" >&2 || true
    return 1
  fi
}

assert_no_files() {
  local dir=$1
  local found
  found="$(find "$dir" -type f -print -quit)"
  if [[ -n "$found" ]]; then
    printf 'ASSERT FAILED: expected no files under %s, found %s\n' "$dir" "$found" >&2
    return 1
  fi
}

assert_temp_clean() {
  local dir=$1
  local found
  found="$(find "$dir/tmp" -mindepth 1 -maxdepth 1 -print -quit)"
  if [[ -n "$found" ]]; then
    printf 'ASSERT FAILED: temporary directory was not cleaned: %s\n' "$found" >&2
    return 1
  fi
}

assert_one_dump_uploaded() {
  local dir=$1
  local dumps=()
  while IFS= read -r file; do
    dumps+=("$file")
  done < <(find "$dir/bucket" -type f -name '*.dump' -print)

  assert_eq "1" "${#dumps[@]}" "uploaded dump count"
  local dump_file="${dumps[0]}"
  assert_file_exists "${dump_file}.sha256"
  assert_eq "PGDMPmock-custom-format-payload" "$(cat "$dump_file")" "uploaded dump content"

  local expected actual
  expected="$(awk '{print $1}' "${dump_file}.sha256")"
  actual="$(sha256sum -- "$dump_file" | awk '{print $1}')"
  assert_eq "$expected" "$actual" "uploaded checksum"
}

test_backup_success() {
  local dir
  dir="$(new_case backup-success)"
  make_compose_files "$dir"

  local status=0
  run_backup "$dir" >"$dir/out" 2>&1 || status=$?

  assert_eq "0" "$status" "backup exit status"
  assert_file_contains "$dir/out" "Backup uploaded: s3://medusa-postgres-backups/postgres/medusa-postgres-"
  assert_file_contains "$dir/mock.log" "docker compose --project-name b2c-medusa-production -f $dir/compose.yaml --env-file $dir/.env exec -T postgres sh -eu -c"
  assert_file_contains "$dir/mock.log" "--format=custom"
  assert_file_contains "$dir/mock.log" "--lock-wait-timeout=60s"
  assert_file_contains "$dir/mock.log" "aws --endpoint-url https://r2.test.invalid --region auto s3 cp"
  assert_file_contains "$dir/mock.log" "s3://medusa-postgres-backups/postgres/medusa-postgres-"
  assert_file_contains "$dir/mock.log" "s3api head-object --bucket medusa-postgres-backups"
  assert_file_not_contains "$dir/mock.log" "backup-secret-value"
  assert_file_not_contains "$dir/out" "backup-secret-value"
  assert_one_dump_uploaded "$dir"
  assert_temp_clean "$dir"
}

test_backup_custom_compose_project() {
  local dir
  dir="$(new_case backup-custom-compose-project)"
  make_compose_files "$dir"

  local status=0
  run_backup "$dir" PRODUCTION_COMPOSE_PROJECT=medusa-site-a >"$dir/out" 2>&1 || status=$?

  assert_eq "0" "$status" "backup exit status"
  assert_file_contains "$dir/mock.log" "docker compose --project-name medusa-site-a -f $dir/compose.yaml"
  assert_temp_clean "$dir"
}

test_backup_rejects_invalid_compose_project() {
  local dir
  dir="$(new_case backup-invalid-compose-project)"
  make_compose_files "$dir"

  local status=0
  run_backup "$dir" PRODUCTION_COMPOSE_PROJECT="bad project" >"$dir/out" 2>&1 || status=$?

  assert_nonzero "$status" "backup exit status"
  assert_file_contains "$dir/out" "PRODUCTION_COMPOSE_PROJECT contains unsupported characters"
  assert_file_not_contains "$dir/mock.log" "docker "
  assert_temp_clean "$dir"
}

test_backup_pg_dump_failure() {
  local dir
  dir="$(new_case backup-pg-dump-failure)"
  make_compose_files "$dir"

  local status=0
  run_backup "$dir" MOCK_DOCKER_COMPOSE_FAIL=1 >"$dir/out" 2>&1 || status=$?

  assert_nonzero "$status" "backup exit status"
  assert_file_contains "$dir/out" "pg_dump failed"
  assert_no_files "$dir/bucket"
  assert_file_not_contains "$dir/mock.log" "aws "
  assert_temp_clean "$dir"
}

test_backup_upload_failure() {
  local dir
  dir="$(new_case backup-upload-failure)"
  make_compose_files "$dir"

  local status=0
  run_backup "$dir" MOCK_AWS_CP_FAIL=1 >"$dir/out" 2>&1 || status=$?

  assert_nonzero "$status" "backup exit status"
  assert_file_contains "$dir/out" "failed to upload PostgreSQL dump"
  assert_no_files "$dir/bucket"
  assert_temp_clean "$dir"
}

test_config_rejects_reused_bucket() {
  local dir
  dir="$(new_case config-reused-bucket)"
  make_compose_files "$dir"

  local status=0
  run_backup "$dir" R2_FILE_BUCKET=medusa-postgres-backups >"$dir/out" 2>&1 || status=$?

  assert_nonzero "$status" "backup exit status"
  assert_file_contains "$dir/out" "must be separate"
  assert_file_not_contains "$dir/mock.log" "docker "
  assert_temp_clean "$dir"
}

test_config_rejects_reused_credential() {
  local dir
  dir="$(new_case config-reused-credential)"
  make_compose_files "$dir"

  local status=0
  run_backup "$dir" R2_ACCESS_KEY_ID=backup-access-key >"$dir/out" 2>&1 || status=$?

  assert_nonzero "$status" "backup exit status"
  assert_file_contains "$dir/out" "must be separate"
  assert_file_not_contains "$dir/mock.log" "docker "
  assert_temp_clean "$dir"
}

test_config_rejects_non_https_endpoint() {
  local dir
  dir="$(new_case config-http-endpoint)"
  make_compose_files "$dir"

  local status=0
  run_backup "$dir" R2_BACKUP_ENDPOINT=http://r2.test.invalid >"$dir/out" 2>&1 || status=$?

  assert_nonzero "$status" "backup exit status"
  assert_file_contains "$dir/out" "https:// R2 endpoint"
  assert_file_not_contains "$dir/mock.log" "docker "
  assert_temp_clean "$dir"
}

test_restore_drill_success() {
  local dir
  dir="$(new_case restore-success)"
  seed_backup "$dir" "postgres/medusa-postgres-20260101T000000Z.dump" "PGDMPold"
  seed_backup "$dir" "postgres/medusa-postgres-20260102T000000Z.dump" "PGDMPnew"

  local status=0
  run_restore "$dir" >"$dir/out" 2>&1 || status=$?

  assert_eq "0" "$status" "restore drill exit status"
  assert_file_contains "$dir/out" "Restore drill succeeded for s3://medusa-postgres-backups/postgres/medusa-postgres-20260102T000000Z.dump"
  assert_file_contains "$dir/out" "user_tables=5"
  assert_file_not_contains "$dir/mock.log" "docker compose"
  assert_file_contains "$dir/mock.log" "docker run --detach --rm --name medusa-restore-drill-"
  assert_file_contains "$dir/mock.log" "--network none"
  assert_file_not_contains "$dir/mock.log" " --publish"
  assert_file_not_contains "$dir/mock.log" " -p "
  assert_file_contains "$dir/mock.log" "pg_restore --list"
  assert_file_contains "$dir/mock.log" "pg_restore --username=restore_drill --dbname=restore_drill --no-owner --no-privileges --exit-on-error"
  assert_file_contains "$dir/mock.log" "docker rm -f medusa-restore-drill-"
  assert_file_contains "$dir/mock.log" "docker volume rm medusa-restore-drill-"
  assert_temp_clean "$dir"
}

test_restore_explicit_object_key() {
  local dir
  dir="$(new_case restore-explicit-key)"
  seed_backup "$dir" "postgres/medusa-postgres-20260101T000000Z.dump" "PGDMPold"
  seed_backup "$dir" "postgres/medusa-postgres-20260102T000000Z.dump" "PGDMPnew"

  local status=0
  run_restore "$dir" --object-key "postgres/medusa-postgres-20260101T000000Z.dump" >"$dir/out" 2>&1 || status=$?

  assert_eq "0" "$status" "restore drill exit status"
  assert_file_contains "$dir/out" "Restore drill succeeded for s3://medusa-postgres-backups/postgres/medusa-postgres-20260101T000000Z.dump"
  assert_file_contains "$dir/mock.log" "s3 cp s3://medusa-postgres-backups/postgres/medusa-postgres-20260101T000000Z.dump"
  assert_file_not_contains "$dir/mock.log" "s3 cp s3://medusa-postgres-backups/postgres/medusa-postgres-20260102T000000Z.dump"
  assert_temp_clean "$dir"
}

test_restore_checksum_mismatch() {
  local dir
  dir="$(new_case restore-checksum-mismatch)"
  local key="postgres/medusa-postgres-20260102T000000Z.dump"
  seed_backup "$dir" "$key" "PGDMPnew"
  printf '%064d  %s\n' 0 "${key##*/}" >"$dir/bucket/$key.sha256"

  local status=0
  run_restore "$dir" >"$dir/out" 2>&1 || status=$?

  assert_nonzero "$status" "restore drill exit status"
  assert_file_contains "$dir/out" "checksum mismatch"
  assert_file_not_contains "$dir/mock.log" "docker run"
  assert_temp_clean "$dir"
}

test_restore_missing_checksum() {
  local dir
  dir="$(new_case restore-missing-checksum)"
  local key="postgres/medusa-postgres-20260102T000000Z.dump"
  seed_backup "$dir" "$key" "PGDMPnew"
  rm -f -- "$dir/bucket/$key.sha256"

  local status=0
  run_restore "$dir" >"$dir/out" 2>&1 || status=$?

  assert_nonzero "$status" "restore drill exit status"
  assert_file_contains "$dir/out" "checksum sidecar"
  assert_file_not_contains "$dir/mock.log" "docker run"
  assert_temp_clean "$dir"
}

test_restore_failure_cleans_up() {
  local dir
  dir="$(new_case restore-failure-cleanup)"
  seed_backup "$dir" "postgres/medusa-postgres-20260102T000000Z.dump" "PGDMPnew"

  local status=0
  run_restore "$dir" MOCK_RESTORE_FAIL=1 >"$dir/out" 2>&1 || status=$?

  assert_nonzero "$status" "restore drill exit status"
  assert_file_contains "$dir/out" "pg_restore failed"
  assert_file_contains "$dir/mock.log" "docker rm -f medusa-restore-drill-"
  assert_file_contains "$dir/mock.log" "docker volume rm medusa-restore-drill-"
  assert_temp_clean "$dir"
}

test_restore_min_tables_failure() {
  local dir
  dir="$(new_case restore-min-tables)"
  seed_backup "$dir" "postgres/medusa-postgres-20260102T000000Z.dump" "PGDMPnew"

  local status=0
  run_restore "$dir" MOCK_TABLE_COUNT=0 >"$dir/out" 2>&1 || status=$?

  assert_nonzero "$status" "restore drill exit status"
  assert_file_contains "$dir/out" "expected at least 1"
  assert_file_contains "$dir/mock.log" "docker rm -f medusa-restore-drill-"
  assert_file_contains "$dir/mock.log" "docker volume rm medusa-restore-drill-"
  assert_temp_clean "$dir"
}

test_restore_container_start_failure_cleans_up() {
  local dir
  dir="$(new_case restore-container-start-failure)"
  seed_backup "$dir" "postgres/medusa-postgres-20260102T000000Z.dump" "PGDMPnew"

  local status=0
  run_restore "$dir" MOCK_DOCKER_RUN_FAIL=1 >"$dir/out" 2>&1 || status=$?

  assert_nonzero "$status" "restore drill exit status"
  assert_file_contains "$dir/out" "failed to start isolated restore container"
  assert_file_contains "$dir/mock.log" "docker volume rm medusa-restore-drill-"
  assert_temp_clean "$dir"
}

passed=0
failed=0

run_case() {
  local name=$1
  shift
  local log="$TEST_ROOT/$name.result"

  set +e
  ( set -Eeuo pipefail; "$@" ) >"$log" 2>&1
  local status=$?
  set -e

  if (( status == 0 )); then
    printf 'PASS %s\n' "$name"
    passed=$((passed + 1))
  else
    printf 'FAIL %s\n' "$name"
    sed 's/^/  /' "$log" >&2
    failed=$((failed + 1))
  fi
}

run_case backup-success test_backup_success
run_case backup-custom-compose-project test_backup_custom_compose_project
run_case backup-invalid-compose-project test_backup_rejects_invalid_compose_project
run_case backup-pg-dump-failure test_backup_pg_dump_failure
run_case backup-upload-failure test_backup_upload_failure
run_case config-reused-bucket test_config_rejects_reused_bucket
run_case config-reused-credential test_config_rejects_reused_credential
run_case config-http-endpoint test_config_rejects_non_https_endpoint
run_case restore-success test_restore_drill_success
run_case restore-explicit-key test_restore_explicit_object_key
run_case restore-checksum-mismatch test_restore_checksum_mismatch
run_case restore-missing-checksum test_restore_missing_checksum
run_case restore-failure-cleanup test_restore_failure_cleans_up
run_case restore-min-tables test_restore_min_tables_failure
run_case restore-container-start-failure test_restore_container_start_failure_cleans_up

printf '\n%d passed, %d failed\n' "$passed" "$failed"
(( failed == 0 ))
