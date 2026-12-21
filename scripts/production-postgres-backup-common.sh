#!/usr/bin/env bash

# Shared helpers for the production PostgreSQL backup and restore-drill scripts.
# This file is sourced by those scripts and is not intended to be executed directly.

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
PRODUCTION_COMPOSE_FILE="${PRODUCTION_COMPOSE_FILE:-$ROOT_DIR/infra/production/compose.yaml}"
PRODUCTION_ENV_FILE="${PRODUCTION_ENV_FILE:-$ROOT_DIR/infra/production/.env}"
R2_BACKUP_REGION="${R2_BACKUP_REGION:-auto}"
R2_BACKUP_PREFIX="${R2_BACKUP_PREFIX:-postgres/}"

fail() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

log() {
  printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

require_command() {
  command -v "$1" >/dev/null 2>&1 || fail "missing required command: $1"
}

require_env() {
  local name=$1
  if [[ -z "${!name:-}" ]]; then
    fail "$name is required"
  fi
}

require_file() {
  local label=$1
  local path=$2
  [[ -n "$path" ]] || fail "$label path is required"
  [[ -f "$path" ]] || fail "$label does not exist: $path"
}

normalize_backup_prefix() {
  local prefix="${1:-postgres/}"
  while [[ "$prefix" == /* ]]; do
    prefix="${prefix#/}"
  done

  if [[ -z "$prefix" ]]; then
    fail "R2_BACKUP_PREFIX must not be empty"
  fi
  if [[ "$prefix" != */ ]]; then
    prefix="${prefix}/"
  fi
  if [[ "$prefix" == *".."* || "$prefix" == *"//"* || "$prefix" == *" "* || "$prefix" == *$'\t'* || "$prefix" == *$'\n'* ]]; then
    fail "R2_BACKUP_PREFIX contains invalid path characters"
  fi
  if [[ ! "$prefix" =~ ^[A-Za-z0-9._/-]+$ ]]; then
    fail "R2_BACKUP_PREFIX contains unsupported characters"
  fi

  printf '%s' "$prefix"
}

validate_backup_bucket() {
  local bucket=$1
  if [[ ! "$bucket" =~ ^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$ ]]; then
    fail "R2_BACKUP_BUCKET must be a 3-63 character lowercase R2 bucket name"
  fi
}

load_backup_r2_config() {
  require_env R2_BACKUP_ENDPOINT
  require_env R2_BACKUP_BUCKET
  require_env R2_BACKUP_ACCESS_KEY_ID
  require_env R2_BACKUP_SECRET_ACCESS_KEY

  R2_BACKUP_ENDPOINT="${R2_BACKUP_ENDPOINT%/}"
  if [[ ! "$R2_BACKUP_ENDPOINT" =~ ^https://[^/[:space:]]+$ ]]; then
    fail "R2_BACKUP_ENDPOINT must be an https:// R2 endpoint"
  fi

  validate_backup_bucket "$R2_BACKUP_BUCKET"

  if [[ "$R2_BACKUP_ACCESS_KEY_ID" =~ [[:space:]] ]]; then
    fail "R2_BACKUP_ACCESS_KEY_ID must not contain whitespace"
  fi

  if [[ -n "${R2_FILE_BUCKET:-}" && "$R2_BACKUP_BUCKET" == "$R2_FILE_BUCKET" ]]; then
    fail "R2_BACKUP_BUCKET must be separate from the application R2_FILE_BUCKET"
  fi
  if [[ -n "${R2_ACCESS_KEY_ID:-}" && "$R2_BACKUP_ACCESS_KEY_ID" == "$R2_ACCESS_KEY_ID" ]]; then
    fail "R2_BACKUP_ACCESS_KEY_ID must be separate from the application R2_ACCESS_KEY_ID"
  fi
  if [[ -n "${R2_SECRET_ACCESS_KEY:-}" && "$R2_BACKUP_SECRET_ACCESS_KEY" == "$R2_SECRET_ACCESS_KEY" ]]; then
    fail "R2_BACKUP_SECRET_ACCESS_KEY must be separate from the application R2_SECRET_ACCESS_KEY"
  fi

  if [[ ! "$R2_BACKUP_REGION" =~ ^[A-Za-z0-9._-]+$ ]]; then
    fail "R2_BACKUP_REGION contains unsupported characters"
  fi

  local normalized_prefix
  normalized_prefix="$(normalize_backup_prefix "$R2_BACKUP_PREFIX")" || exit 1
  R2_BACKUP_PREFIX="$normalized_prefix"
}

require_common_commands() {
  require_command awk
  require_command basename
  require_command chmod
  require_command cut
  require_command date
  require_command env
  require_command head
  require_command mktemp
  require_command rm
  require_command sha256sum
  require_command sort
  require_command tail
  require_command tr
  require_command wc
}

aws_cli() {
  env -u AWS_PROFILE -u AWS_SESSION_TOKEN \
    AWS_ACCESS_KEY_ID="$R2_BACKUP_ACCESS_KEY_ID" \
    AWS_SECRET_ACCESS_KEY="$R2_BACKUP_SECRET_ACCESS_KEY" \
    AWS_DEFAULT_REGION="$R2_BACKUP_REGION" \
    AWS_CONFIG_FILE=/dev/null \
    AWS_SHARED_CREDENTIALS_FILE=/dev/null \
    AWS_EC2_METADATA_DISABLED=true \
    AWS_PAGER="" \
    AWS_CLI_AUTO_PROMPT=off \
    AWS_REQUEST_CHECKSUM_CALCULATION=when_required \
    aws --endpoint-url "$R2_BACKUP_ENDPOINT" --region "$R2_BACKUP_REGION" "$@"
}

create_secure_temp_dir() {
  local purpose=$1
  local base="${TMPDIR:-/tmp}"
  [[ -d "$base" ]] || fail "TMPDIR does not exist: $base"

  work_dir="$(mktemp -d "$base/medusa-postgres-${purpose}.XXXXXX")" || fail "failed to create a secure temporary directory"
  chmod 700 "$work_dir"
}

cleanup_secure_temp_dir() {
  if [[ -n "${work_dir:-}" && -d "$work_dir" ]]; then
    if ! rm -rf -- "$work_dir"; then
      printf 'WARNING: could not remove temporary directory: %s\n' "$work_dir" >&2
      return 1
    fi
  fi
  return 0
}

validate_custom_dump_header() {
  local dump_file=$1
  [[ -s "$dump_file" ]] || fail "PostgreSQL dump is empty"

  local magic
  magic="$(head -c 5 -- "$dump_file" 2>/dev/null || true)"
  [[ "$magic" == "PGDMP" ]] || fail "PostgreSQL dump does not have a custom-format archive header"
}

sha256_of_file() {
  local file=$1
  sha256sum -- "$file" | awk '{print $1}'
}

verify_backup_checksum() {
  local dump_file=$1
  local checksum_file=$2

  [[ -s "$checksum_file" ]] || fail "backup checksum sidecar is empty"

  local expected actual
  expected="$(awk 'NR == 1 {print $1}' "$checksum_file")"
  [[ "$expected" =~ ^[0-9a-fA-F]{64}$ ]] || fail "backup checksum sidecar does not contain a SHA-256 digest"

  actual="$(sha256_of_file "$dump_file")" || fail "could not calculate the SHA-256 digest of the downloaded dump"
  expected="$(printf '%s' "$expected" | tr '[:upper:]' '[:lower:]')"
  actual="$(printf '%s' "$actual" | tr '[:upper:]' '[:lower:]')"

  [[ "$actual" == "$expected" ]] || fail "backup checksum mismatch"
}

validate_backup_object_key() {
  local key=$1

  [[ -n "$key" ]] || fail "backup object key is empty"
  [[ "$key" != /* ]] || fail "backup object key must not start with /"
  [[ "$key" != *".."* ]] || fail "backup object key must not contain .."
  [[ "$key" != *" "* && "$key" != *$'\t'* && "$key" != *$'\n'* ]] || fail "backup object key contains whitespace"
  [[ "$key" == *.dump ]] || fail "backup object key must end with .dump"
  if [[ ! "$key" =~ ^[A-Za-z0-9._/-]+$ ]]; then
    fail "backup object key contains unsupported characters"
  fi
}

verify_remote_object_size() {
  local key=$1
  local expected_size=$2

  local actual_size
  actual_size="$(aws_cli s3api head-object \
    --bucket "$R2_BACKUP_BUCKET" \
    --key "$key" \
    --query 'ContentLength' \
    --output text)" || fail "failed to verify uploaded object: s3://${R2_BACKUP_BUCKET}/${key}"

  [[ "$actual_size" =~ ^[0-9]+$ ]] || fail "remote object size check returned an invalid value for: $key"
  [[ "$actual_size" == "$expected_size" ]] || fail "remote object size mismatch for $key (expected $expected_size, got $actual_size)"
}

find_latest_backup_key() {
  local listing
  listing="$(aws_cli s3api list-objects-v2 \
    --bucket "$R2_BACKUP_BUCKET" \
    --prefix "$R2_BACKUP_PREFIX" \
    --query 'Contents[].[Key,LastModified]' \
    --output text)" || fail "failed to list backups under s3://${R2_BACKUP_BUCKET}/${R2_BACKUP_PREFIX}"

  local latest
  latest="$(printf '%s\n' "$listing" | awk -F '\t' '
    NF >= 2 && $1 ~ /\.dump$/ { print $2 "\t" $1; next }
    NF == 1 && $1 ~ /\.dump$/ { print $1 "\t" $1 }
  ' | LC_ALL=C sort | tail -n 1 | cut -f2-)"

  [[ -n "$latest" ]] || fail "no PostgreSQL backup objects found under s3://${R2_BACKUP_BUCKET}/${R2_BACKUP_PREFIX}"
  printf '%s' "$latest"
}
