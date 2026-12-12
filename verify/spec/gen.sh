#!/usr/bin/env bash
# Prints the Rust-migration measurement spec (R.1.2) for the tree this script sits in.
# Every count is computed here; a hand edit of the generated file is a defect.

export LC_ALL=C
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly ROOT
readonly COMPOSE="$ROOT/docker-compose.yml"
readonly CLASSIC_ROUTES="$ROOT/src/cms/server/admin/handlers/__init__.py"
readonly PANEL_APP="$ROOT/admin-panel/src/app"
readonly SOURCE_DIRS=(src/cms/service src/cms/io src/cms/server)
readonly CONFIG_SAMPLE="$ROOT/config.toml.example"
readonly CMS_SAMPLE="$ROOT/config/cms.sample.toml"

# DoM-1 blocked vocabulary. A declared rule, not a count.
readonly BLOCKED_PATTERNS=(bash "sh -c" python python3 wait-for-it pgrep)
readonly SETUP_PY="$ROOT/src/setup.py"

toml_quote() {
  local escaped=${1//\\/\\\\}
  printf '"%s"' "${escaped//\"/\\\"}"
}

# Reads one item per line and prints a TOML array. Trailing commas are legal TOML.
toml_array() {
  local item separator=""
  printf '['
  while IFS= read -r item; do
    [[ -n "$item" ]] || continue
    printf '%s' "$separator"
    toml_quote "$item"
    separator=','
  done
  printf ']'
}

count_lines() {
  awk 'NF { count++ } END { print count + 0 }'
}

# Service blocks from the compose file: name, SERVICE_TYPE, published container port.
compose_service_rows() {
  awk '
    function take_port(line, value, fields, count) {
      if (port != "") return
      value = line
      gsub(/[",]/, "", value)
      gsub(/\$\{[A-Za-z_][A-Za-z0-9_]*:-/, "", value)
      gsub(/\$\{[A-Za-z_][A-Za-z0-9_]*\}/, "", value)
      gsub(/}/, "", value)
      count = split(value, fields, ":")
      port = fields[count]
    }
    function finish() {
      if (name != "" && kind != "") printf "%s\t%s\t%s\n", name, kind, port
      name = ""; kind = ""; port = ""; want_ports = 0
    }
    /^  [a-z0-9-]+:$/ { finish(); name = $1; sub(/:$/, "", name); next }
    name != "" && /^ +SERVICE_TYPE: / { kind = $2; next }
    name != "" && /^    ports:$/ { want_ports = 1; next }
    want_ports && /^      - "/ { take_port($0); want_ports = 0; next }
    want_ports && !/^      - / { want_ports = 0 }
    END { finish() }
  ' "$COMPOSE"
}

rpc_count_in_service_file() {
  local file="$ROOT/src/cms/service/$1.py"
  [[ -f "$file" ]] || { printf '0'; return; }
  grep -c '@rpc_method' "$file" || true
}

emit_conventions() {
  printf '[conventions]\n'
  printf 'rule = "DoM-1 blocked vocabulary; declared here, enforced by ./cms verify no-scripts"\n'
  printf 'blocked_patterns = '
  printf '%s\n' "${BLOCKED_PATTERNS[@]}" | toml_array
  printf '\n\n'
}

emit_services() {
  local rows name kind port
  rows="$(compose_service_rows)"
  printf '[services]\ncount = %s\n\n' "$(printf '%s\n' "$rows" | count_lines)"
  while IFS=$'\t' read -r name kind port; do
    [[ -n "$name" ]] || continue
    printf '[[services.list]]\nname = "%s"\ntype = "%s"\nport = %s\nrpc_methods = %s\n\n' \
      "$name" "$kind" "$port" "$(rpc_count_in_service_file "$kind")"
  done <<< "$rows"
}

# One row per @rpc_method: repo-relative module path and method name.
rpc_rows() {
  local dir
  for dir in "${SOURCE_DIRS[@]}"; do
    grep -rn --include='*.py' -A4 '@rpc_method' "$ROOT/$dir" || true
  done |
    awk '
      /^--$/ { pending = 0; next }
      /@rpc_method/ { pending = 1; next }
      pending != 1 || !/def / { next }
      {
        count = split($0, parts, "def ")
        prefix = parts[1]
        name = parts[count]
        sub(/\(.*/, "", name)
        sub(/^[[:space:]]+/, "", name)
        sub(/-[0-9]+-[[:space:]]*$/, "", prefix)
        print prefix "\t" name
        pending = 0
      }' |
    sed "s|$ROOT/||" |
    sort -k1,1 -k2,2
}

count_rpc_in_dir() {
  local dir=$1
  rpc_rows | awk -F'\t' -v dir="$dir" 'index($1, dir "/") == 1 { count++ } END { print count + 0 }'
}

emit_rpc() {
  local module name previous="" separator="" is_open=0
  printf '[rpc]\ntotal = %s\nservice = %s\nbase = %s\nadmin = %s\n' \
    "$(rpc_rows | count_lines)" \
    "$(count_rpc_in_dir src/cms/service)" \
    "$(count_rpc_in_dir src/cms/io)" \
    "$(rpc_rows | awk -F'\t' 'index($1, "src/cms/service/") != 1 && index($1, "src/cms/io/") != 1 { count++ } END { print count + 0 }')"
  while IFS=$'\t' read -r module name; do
    [[ -n "$module" ]] || continue
    if [[ "$module" != "$previous" ]]; then
      [[ "$is_open" -eq 0 ]] || printf ']\n'
      printf '\n[[rpc.module]]\npath = "%s"\nmethods = [' "$module"
      previous="$module"
      is_open=1
      separator=""
    fi
    printf '%s"%s"' "$separator" "$name"
    separator=", "
  done < <(rpc_rows)
  [[ "$is_open" -eq 0 ]] || printf ']\n'
  printf '\n'
}

emit_routes() {
  local panel_app_paths panel_api_paths classic_rows classic_paths handler_classes handler_modules
  panel_app_paths="$(cd "$PANEL_APP" && find . -name 'route.ts' | sed 's|^\./||' | sort)"
  panel_api_paths="$(printf '%s\n' "$panel_app_paths" | grep '^api/' || true)"
  classic_rows="$(grep -oE '\(r"[^"]*", [A-Za-z_][A-Za-z0-9_]*' "$CLASSIC_ROUTES" |
    sed -E 's|^\(r"([^"]*)", ([A-Za-z_][A-Za-z0-9_]*)|\1\t\2|')"
  classic_paths="$(printf '%s\n' "$classic_rows" | awk -F'\t' 'NF { print $1 }' | sort)"
  handler_classes="$(printf '%s\n' "$classic_rows" | awk -F'\t' 'NF { print $2 }' | sort -u)"
  handler_modules="$(grep -lE '^class ' "$ROOT"/src/cms/server/admin/handlers/*.py | count_lines)"
  printf '[routes]\npanel_app = %s\npanel_api = %s\nclassic_admin = %s\nclassic_handler_classes = %s\nclassic_handler_modules = %s\n' \
    "$(printf '%s\n' "$panel_app_paths" | count_lines)" \
    "$(printf '%s\n' "$panel_api_paths" | count_lines)" \
    "$(printf '%s\n' "$classic_paths" | count_lines)" \
    "$(printf '%s\n' "$handler_classes" | count_lines)" \
    "$handler_modules"
  printf 'panel_api_paths = '
  printf '%s\n' "$panel_api_paths" | toml_array
  printf '\nclassic_paths = '
  printf '%s\n' "$classic_paths" | toml_array
  printf '\n\n'
}

# Key counts under one documented rule: comment and blank lines excluded.
assignment_count() {
  awk '!/^[[:space:]]*(#|$)/ && /=/' "$1" | count_lines
}

table_header_count() {
  awk '/^\[/' "$1" | count_lines
}

emit_settings() {
  printf '[settings]\nrule = "assignments: non-comment lines holding an equals sign; tables: lines opening a bracket header"\n'
  printf 'config_toml_assignments = %s\nconfig_toml_tables = %s\n' \
    "$(assignment_count "$CONFIG_SAMPLE")" "$(table_header_count "$CONFIG_SAMPLE")"
  printf 'cms_toml_assignments = %s\ncms_toml_tables = %s\n\n' \
    "$(assignment_count "$CMS_SAMPLE")" "$(table_header_count "$CMS_SAMPLE")"
}

registry_names() {
  awk -v group="\"$1\": [" '
    index($0, group) { active = 1; next }
    active && /^ *\]/ { exit }
    active && /"[A-Za-z_][A-Za-z0-9_]*=/ {
      name = $0
      sub(/^[[:space:]]*"/, "", name)
      sub(/=.*/, "", name)
      print name
    }
  ' "$SETUP_PY" | sort
}

emit_grading() {
  local task_types score_types
  task_types="$(registry_names cms.grading.tasktypes)"
  score_types="$(registry_names cms.grading.scoretypes)"
  printf '[grading]\ntasktypes = %s\ntasktype_names = ' "$(printf '%s\n' "$task_types" | count_lines)"
  printf '%s\n' "$task_types" | toml_array
  printf '\nscoretypes = %s\nscoretype_names = ' "$(printf '%s\n' "$score_types" | count_lines)"
  printf '%s\n' "$score_types" | toml_array
  printf '\n\n'
}

main() {
  cat <<'HEADER'
# Rust-migration measurement spec (R.1.2). Generated file: do not edit by hand.
# Regenerate: ./cms verify spec-write   Prove it fresh: ./cms verify spec-fresh
# A stale file means the tree moved, not that the file needs an edit.

[spec]
generator = "verify/spec/gen.sh"
oracle = "static"

HEADER
  emit_conventions
  emit_services
  emit_rpc
  emit_routes
  emit_settings
  emit_grading
}

main
