#!/usr/bin/env bash
set -Eeuo pipefail

# Safe local acceptance helper. It intentionally manages only this repository's
# named Compose project and a bridge process whose PID it records itself.

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
COMPOSE_FILE="$ROOT_DIR/infra/local/compose.yaml"
STATE_DIR="$ROOT_DIR/.claude/local-acceptance"
BRIDGE_PID_FILE="$STATE_DIR/bridge.pid"
BRIDGE_IP_FILE="$STATE_DIR/bridge.ip"
START_LOG="$STATE_DIR/start.log"
BOOTSTRAP_LOG="$STATE_DIR/bootstrap.log"
BRIDGE_MARKER="medusa-local-acceptance-bridge"
KEY_FILE="${LOCAL_PUBLISHABLE_KEY_FILE:-/tmp/local-publishable-key}"

umask 077

compose() {
  docker compose -f "$COMPOSE_FILE" "$@"
}

fail() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

require_command() {
  command -v "$1" >/dev/null 2>&1 || fail "missing required command: $1"
}

require_docker() {
  require_command docker
  docker info >/dev/null 2>&1 || fail "Docker is unavailable; start Docker Desktop/Engine and retry"
}

ensure_state_dir() {
  mkdir -p "$STATE_DIR"
  chmod 700 "$STATE_DIR"
}

eth0_address() {
  require_command ip
  local address
  while read -r _ _ _ address _; do
    address="${address%%/*}"
    if [[ -n "$address" ]]; then
      printf '%s\n' "$address"
      return 0
    fi
  done < <(ip -4 -o addr show dev eth0 scope global 2>/dev/null)
  return 1
}

listener_on_address() {
  local address=$1
  local port=$2
  local escaped_address=${address//./\\.}
  ss -ltnH 2>/dev/null | grep -Eq "(^|[[:space:]])${escaped_address}:${port}([[:space:]]|$)"
}

local_storefront_ready() {
  curl --silent --show-error --fail --max-time 3 \
    http://127.0.0.1:8000/ >/dev/null 2>&1
}

backend_health_ready() {
  curl --silent --show-error --fail --max-time 3 \
    http://127.0.0.1:9000/health >/dev/null 2>&1
}

wait_for() {
  local label=$1
  local timeout_seconds=$2
  local check_function=$3
  local started_at now
  started_at=$(date +%s)
  while true; do
    if "$check_function"; then
      printf '%s is ready.\n' "$label"
      return 0
    fi
    now=$(date +%s)
    if (( now - started_at >= timeout_seconds )); then
      printf 'ERROR: timed out waiting for %s.\n' "$label" >&2
      return 1
    fi
    sleep 2
  done
}

backend_container_id() {
  compose ps -q backend-server 2>/dev/null || true
}

key_configured() {
  local container_id
  container_id=$(backend_container_id)
  [[ -n "$container_id" ]] || return 1
  [[ "$(docker inspect -f '{{.State.Running}}' "$container_id" 2>/dev/null || true)" == "true" ]] || return 1
  compose exec -T \
    -e "LOCAL_PUBLISHABLE_KEY_FILE=$KEY_FILE" \
    backend-server sh -c 'test -s "$LOCAL_PUBLISHABLE_KEY_FILE"' \
    >/dev/null 2>&1
}

read_publishable_key() {
  local key
  key=$(compose exec -T \
    -e "LOCAL_PUBLISHABLE_KEY_FILE=$KEY_FILE" \
    backend-server sh -c 'cat "$LOCAL_PUBLISHABLE_KEY_FILE"' 2>/dev/null \
    | tr -d '\r\n') || return 1
  [[ -n "$key" ]] || return 1
  case "$key" in
    replace-after-local-admin-setup|pk_build_placeholder)
      return 1
      ;;
  esac
  printf '%s' "$key"
}

bridge_pid_owned() {
  local pid
  [[ -s "$BRIDGE_PID_FILE" ]] || return 1
  pid=$(<"$BRIDGE_PID_FILE")
  [[ "$pid" =~ ^[0-9]+$ ]] || return 1
  [[ -r "/proc/$pid/cmdline" ]] || return 1
  tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null | grep -Fq "$BRIDGE_MARKER"
}

bridge_pid_running() {
  local pid
  bridge_pid_owned || return 1
  pid=$(<"$BRIDGE_PID_FILE")
  kill -0 "$pid" 2>/dev/null
}

stop_recorded_bridge() {
  local pid
  if bridge_pid_owned; then
    pid=$(<"$BRIDGE_PID_FILE")
    kill "$pid" 2>/dev/null || true
    for _ in 1 2 3 4 5; do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.2
    done
    if kill -0 "$pid" 2>/dev/null; then
      kill -KILL "$pid" 2>/dev/null || true
    fi
  fi
  rm -f -- "$BRIDGE_PID_FILE" "$BRIDGE_IP_FILE"
}

bridge_javascript() {
  cat <<'NODE'
const net = require("node:net");
const bindHost = process.argv[1];
const marker = process.argv[2];
if (!bindHost || marker !== "medusa-local-acceptance-bridge") process.exit(2);
process.title = marker;
const server = net.createServer((client) => {
  const upstream = net.connect(8000, "127.0.0.1");
  const close = () => { client.destroy(); upstream.destroy(); };
  client.pipe(upstream);
  upstream.pipe(client);
  client.on("error", close);
  upstream.on("error", close);
  client.on("close", () => upstream.destroy());
  upstream.on("close", () => client.destroy());
});
server.on("error", () => process.exit(1));
server.listen(8000, bindHost);
process.on("SIGTERM", () => server.close(() => process.exit(0)));
process.on("SIGINT", () => server.close(() => process.exit(0)));
NODE
}

start_bridge() {
  require_command curl
  require_command ss
  require_command node
  ensure_state_dir

  local address
  address=$(eth0_address) || fail "could not find a global IPv4 address on eth0"

  if bridge_pid_running; then
    local recorded_address
    recorded_address=$(<"$BRIDGE_IP_FILE" 2>/dev/null || true)
    if [[ "$recorded_address" == "$address" ]]; then
      printf 'Temporary WSL bridge is already running on %s:8000.\n' "$address"
      return 0
    fi
    stop_recorded_bridge
  elif [[ -e "$BRIDGE_PID_FILE" ]]; then
    # A stale PID file is script-owned state; never signal an unverified PID.
    rm -f -- "$BRIDGE_PID_FILE" "$BRIDGE_IP_FILE"
  fi

  if listener_on_address "$address" 8000; then
    printf 'WSL address %s:8000 is already listening; no bridge was started.\n' "$address"
    printf '%s\n' "$address" >"$BRIDGE_IP_FILE"
    return 0
  fi

  local bridge_code pid
  bridge_code=$(bridge_javascript)
  nohup node -e "$bridge_code" "$address" "$BRIDGE_MARKER" >/dev/null 2>&1 &
  pid=$!
  printf '%s\n' "$pid" >"$BRIDGE_PID_FILE"
  printf '%s\n' "$address" >"$BRIDGE_IP_FILE"
  sleep 0.3
  if ! bridge_pid_running || ! listener_on_address "$address" 8000; then
    stop_recorded_bridge
    fail "temporary WSL bridge could not bind ${address}:8000; check whether another process owns that port"
  fi
  printf 'Started temporary WSL bridge %s (PID %s) -> 127.0.0.1:8000.\n' "$address:8000" "$pid"
}

portproxy_add_command() {
  local address=$1
  printf 'Administrator PowerShell (not run automatically): netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=8000 connectaddress=%s connectport=8000\n' "$address"
}

portproxy_delete_command() {
  printf 'Administrator PowerShell (not run automatically): netsh interface portproxy delete v4tov4 listenaddress=127.0.0.1 listenport=8000\n'
}

run_status() {
  require_docker
  require_command ss
  printf 'Repository: %s\n' "$ROOT_DIR"
  printf 'Branch: %s\n' "$(git -C "$ROOT_DIR" branch --show-current)"
  printf 'Key configured: %s\n' "$(if key_configured; then printf true; else printf false; fi)"
  printf 'Compose services:\n'
  compose ps --all || true
  printf 'Relevant listeners:\n'
  local listeners
  listeners=$(ss -ltnH 2>/dev/null | grep -E ':(8000|9000|55432|56379)[[:space:]]' || true)
  if [[ -n "$listeners" ]]; then
    printf '%s\n' "$listeners"
  else
    printf 'none\n'
  fi
  if bridge_pid_running; then
    printf 'Bridge PID: %s (running)\n' "$(<"$BRIDGE_PID_FILE")"
  else
    printf 'Bridge PID: none recorded/running\n'
  fi
}

run_start() {
  require_docker
  require_command curl
  require_command ss
  ensure_state_dir
  printf 'Building and starting PostgreSQL, Redis, Backend Server/Worker, and Storefront from current source.\n'
  if ! compose up -d --build --force-recreate postgres redis backend-server backend-worker >"$START_LOG" 2>&1; then
    printf 'ERROR: Compose backend start failed; no secret output was shown.\n' >&2
    printf 'Protected diagnostic log: %s\n' "$START_LOG" >&2
    return 1
  fi
  wait_for 'Backend health' 180 backend_health_ready || {
    printf 'Protected diagnostic log: %s\n' "$START_LOG" >&2
    return 1
  }

  if ! key_configured; then
    printf 'Protected publishable key is absent; running the idempotent local bootstrap.\n'
    if ! compose exec -T \
      -e "LOCAL_ADMIN_EMAIL=${LOCAL_ADMIN_EMAIL:-}" \
      -e "LOCAL_PUBLISHABLE_KEY_FILE=$KEY_FILE" \
      backend-server npm run bootstrap:local --workspace=@b2c/backend \
      >"$BOOTSTRAP_LOG" 2>&1; then
      printf 'ERROR: local bootstrap failed. Ensure an existing local admin matches LOCAL_ADMIN_EMAIL (or the documented default), then retry.\n' >&2
      printf 'Protected diagnostic log: %s\n' "$BOOTSTRAP_LOG" >&2
      return 1
    fi
  fi

  local publishable_key
  publishable_key=$(read_publishable_key) || {
    printf 'ERROR: no usable protected publishable key is available in the Backend container. Run the local admin/bootstrap setup, then retry.\n' >&2
    return 1
  }
  printf 'Recreating Storefront from current source with the protected key (key value is not displayed).\n'
  if ! NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY="$publishable_key" \
    docker compose -f "$COMPOSE_FILE" up -d --build --force-recreate storefront >>"$START_LOG" 2>&1; then
    printf 'ERROR: Storefront start failed; no secret output was shown.\n' >&2
    printf 'Protected diagnostic log: %s\n' "$START_LOG" >&2
    return 1
  fi
  wait_for 'Storefront' 180 local_storefront_ready || {
    printf 'Protected diagnostic log: %s\n' "$START_LOG" >&2
    return 1
  }
  start_bridge
  local address
  address=$(eth0_address) || fail "could not find a global IPv4 address on eth0"
  portproxy_add_command "$address"
  printf 'Local acceptance services are ready at http://localhost:8000.\n'
}

run_forward() {
  require_command curl
  require_command ss
  if ! local_storefront_ready; then
    fail 'Storefront is not ready at 127.0.0.1:8000; run start first'
  fi
  start_bridge
  local address
  address=$(eth0_address) || fail "could not find a global IPv4 address on eth0"
  portproxy_add_command "$address"
}

run_e2e() {
  require_command npm
  require_command curl
  require_docker
  if ! local_storefront_ready; then
    fail 'Storefront is not ready at http://localhost:8000; e2e does not start services, so run start first'
  fi
  if ! key_configured; then
    fail 'protected publishable key is not configured in the Backend container; run start and local bootstrap first'
  fi
  printf 'Running existing Playwright tests against http://localhost:8000 (no services started).\n'
  PLAYWRIGHT_BASE_URL=http://localhost:8000 \
    npm run test:e2e --workspace=@b2c/storefront -- "$@"
}

run_stop() {
  require_docker
  stop_recorded_bridge
  if ! compose stop >/dev/null 2>&1; then
    printf 'ERROR: Compose stop failed; no containers were removed.\n' >&2
    return 1
  fi
  rm -f -- "$START_LOG" "$BOOTSTRAP_LOG"
  printf 'Stopped the recorded temporary bridge and Compose services; volumes and data were not touched.\n'
  portproxy_delete_command
}

usage() {
  printf 'Usage: %s {status|start|forward|e2e|stop} [playwright args...]\n' "$0" >&2
}

command_name=${1:-}
if [[ $# -gt 0 ]]; then
  shift
fi
case "$command_name" in
  status) run_status "$@" ;;
  start) run_start "$@" ;;
  forward) run_forward "$@" ;;
  e2e) run_e2e "$@" ;;
  stop) run_stop "$@" ;;
  *) usage; exit 2 ;;
esac
