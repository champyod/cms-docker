#!/usr/bin/env bash
# A throwaway docker stack for one service of the CMS core image: its own network and loopback
# port, no volume, and a config that lives only in the container. Sourced by
# verify/rpc/capture-methods.sh; every function names its own resources so nothing here can reach
# the operator's containers.

# Writes the service config: $1 is the directory to write cms.toml into, $2 the RPC port inside
# the container, $3 the RPC secret.
stack_write_config() {
  local dir=$1 inner_port=$2 secret=$3 web
  web="$(openssl rand -hex 16)"
  cat > "$dir/cms.toml" <<TOML
[global]
backdoor = false
file_log_debug = false
stream_log_detailed = false
log_dir = "/tmp/cms-log"

[services]
LogService = [["0.0.0.0", $inner_port]]

[database]
url = "postgresql+psycopg2://cmsuser:pw@127.0.0.1:29999/cmsdb"

[rpc]
secret = "$secret"

[web_server]
secret_key = "$web"
TOML
  chmod 0644 "$dir/cms.toml"
}

# Removes a previous run's own throwaway resources, then makes the network: $1 container, $2 network.
stack_prepare() {
  local container=$1 net=$2
  docker rm -f "$container" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  docker network create "$net" >/dev/null
}

# Starts the service: $1 container, $2 network, $3 host, $4 published port, $5 inner port,
# $6 image, $7 config directory, $8 the command run inside the image.
stack_start() {
  local container=$1 net=$2 host=$3 port=$4 inner_port=$5 image=$6 dir=$7 command=$8
  docker run -d --name "$container" --network "$net" --hostname "$container" \
    -p "$host:$port:$inner_port" \
    -v "$dir/cms.toml:/usr/local/etc/cms.toml:ro" \
    -e CMS_CONFIG=/usr/local/etc/cms.toml \
    "$image" /bin/bash -lc "$command" >/dev/null
}

# Waits for the service's own ready line: $1 container, $2 attempts. Logs are printed on failure.
stack_wait_until_up() {
  local container=$1 tries=$2 attempt=0
  while ! docker logs "$container" 2>&1 | grep -q 'up and running'; do
    attempt=$((attempt + 1))
    if [[ "$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null)" != "true" ]]; then
      docker logs "$container" 2>&1 | tail -20 >&2
      echo "the Python service exited before it was ready" >&2
      return 1
    fi
    if [[ "$attempt" -gt "$tries" ]]; then
      docker logs "$container" 2>&1 | tail -20 >&2
      echo "the Python service did not report ready" >&2
      return 1
    fi
    sleep 0.5
  done
}

# Removes the container, the network and the config directory: $1 container, $2 network, $3 dir.
stack_cleanup() {
  local container=$1 net=$2 dir=$3
  docker rm -f "$container" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  if [[ -n "$dir" && -d "$dir" ]]; then
    rm -rf "$dir"
  fi
}

# Fails when any of the three is still there: $1 container, $2 network, $3 dir.
stack_ensure_gone() {
  local container=$1 net=$2 dir=$3 left
  left="$(docker ps -a --filter "name=$container" --format '{{.Names}}')"
  if [[ -n "$left" ]]; then
    echo "capture: container $left survived" >&2
    return 1
  fi
  left="$(docker network ls --filter "name=$net" --format '{{.Names}}')"
  if [[ -n "$left" ]]; then
    echo "capture: network $left survived" >&2
    return 1
  fi
  if [[ -n "$dir" && -d "$dir" ]]; then
    echo "capture: $dir survived" >&2
    return 1
  fi
}
