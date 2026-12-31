#!/usr/bin/env bash
# __update_engine.sh — configuration update engine for CMS Docker.
#
# Modes:
#   (none)   Interactive section walk over all managed variables.
#   --fix    Non-interactive: regenerate ONLY missing/invalid required vars.
#   --fresh  Full first-time walk: every var written, defaults offered instead
#            of keeping current values.
#
set -eu
# pipefail only if available
if (set -o pipefail 2>/dev/null); then
    set -o pipefail
fi

CMS_ROOT="${CMS_DOCKER_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
cd "$CMS_ROOT"

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
source "${SCRIPT_DIR}/__lib/common.sh"
declare -F is_default_secret >/dev/null 2>&1 || is_default_secret() {
  local v="${1:-}"
  [ -z "$v" ] && return 0
  case "$v" in cmspassword|usern4me|passw0rd|DEFAULT_SECRET_KEY) return 0 ;; esac
  [[ "$v" == CHANGE_ME* || "$v" == YOUR_* || "$v" == *PASSWORD_HERE* ]]
}

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
NC='\033[0m'

print_info()    { echo -e "${BLUE}[INFO]${NC} $1"; }
print_success() { echo -e "${GREEN}[✓]${NC} $1"; }
print_warning() { echo -e "${YELLOW}[!]${NC} $1"; }
print_error()   { echo -e "${RED}[✗]${NC} $1"; }
print_step()    { echo -e "${CYAN}[STEP]${NC} $1"; }

DRY_RUN=false
CONFIG_TOML="config.toml"
CONFIG_EXAMPLE="config.toml.example"
ASSUME_YES=0
MODE="walk"
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=true ;;
    --fix)     MODE="fix" ;;
    --fresh)   MODE="fresh" ;;
    --update-server) MODE="update-server" ;;
    --yes|-y)  ASSUME_YES=1 ;;
    -h|--help) sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) log_die "unknown option: $arg (use: --fix | --fresh | --dry-run | --yes)" 2 ;;
  esac
done

# quote_toml_value <value> — bare for true/false/pure numbers, else double-quoted
quote_toml_value() { case "$1" in true|false) echo "$1";; *[!0-9]*|"") echo "\"$1\"";; *) echo "$1";; esac; }

# Rewrite KEY inside [section] of config.toml, preserving any trailing inline
# comment. $1 is the section header as written in the file, e.g. "[core]".
# Bare value for true/false/pure numbers, double-quoted otherwise. A missing
# key is appended to its section; a missing section is appended at EOF.
update_toml_var() {
    local section=$1
    local key=$2
    local value=$3
    local toml="$CONFIG_TOML"

    if [ ! -f "$toml" ]; then
        cp "$CONFIG_EXAMPLE" "$toml"
    fi

    local line
    line="${key} = $(quote_toml_value "$value")"

    local tmp
    tmp=$(mktemp)
    awk -v section="$section" -v k="$key" -v newline="$line" '
        { line = $0; sub(/[ \t\r]+$/, "", line); if (line == section) { insec = 1; seen = 1; print; next } }
        /^\[/ {
            if (insec && !done) { print newline; done = 1 }
            insec = 0; print; next
        }
        insec && !done {
            p = $1; gsub(/[ \t]/, "", p)
            if (p == k) {
                comment = ""
                idx = index($0, "#")
                if (idx > 0) comment = " " substr($0, idx)
                print newline comment
                done = 1
                next
            }
        }
        { print }
        END {
            if (insec && !done) { print newline }
            else if (!seen) { print ""; print section; print newline }
        }
    ' "$toml" > "$tmp"
    mv "$tmp" "$toml"
}

run_or_print() {
    local command="$1"
    if [ "$DRY_RUN" = "true" ]; then
        echo "DRY-RUN: Would run: $command"
    else
        eval "$command"
    fi
}

is_positive_int() {
    case "$1" in
        ''|*[!0-9]*) return 1 ;;
        *) [ "$1" -gt 0 ] ;;
    esac
}

check_connection() {
    local host=$1
    local port=$2
    local timeout=3
    if timeout $timeout bash -c "cat < /dev/tcp/$host/$port" >/dev/null 2>&1; then
        return 0
    elif command -v nc >/dev/null 2>&1; then
        nc -z -w $timeout "$host" "$port" >/dev/null 2>&1
        return $?
    fi
    return 1
}

run_update_mode() {
    print_step "Update Mode"
    print_info "Using automated shard-aware update script (scripts/__update-server.sh)..."
    chmod +x scripts/__update-server.sh
    ./scripts/__update-server.sh
    print_success "Update completed via update-server.sh."
    exit 0
}

ensure_worker_cgroup_setup() {
    if [ ! -d "/sys/fs/cgroup/cms-isolate" ]; then
        echo ""
        print_warning "Worker sandbox cgroups not found (/sys/fs/cgroup/cms-isolate)."
        read -p "Would you like to automatically configure worker cgroups now? (Requires sudo) (y/n) [y]: " AUTO_CGROUP
        AUTO_CGROUP=${AUTO_CGROUP:-y}
        if [ "$AUTO_CGROUP" = "y" ]; then
            print_info "Running __worker_cgroup_setup.sh..."
            chmod +x ./scripts/__worker_cgroup_setup.sh
            if run_privileged ./scripts/__worker_cgroup_setup.sh; then
                print_success "Worker cgroups configured successfully."
            else
                print_error "Failed to configure cgroups. Worker might not start correctly."
            fi
        else
            print_warning "Cgroup setup skipped. You may need to run scripts/__worker_cgroup_setup.sh manually."
        fi
    fi
}

propagate_generated() {
    if [ ! -f Makefile ]; then
        print_warning "No Makefile here — skipping derived-file propagation (make env / inject_config)."
        return 0
    fi
    run_or_print "make env"
    # WHY the re-export below: run_or_print runs each command in its own process, so
    # the exports `make env` made died with that subprocess and the injector then
    # read an empty environment. Every _set_* found nothing to write and returned
    # without a word, so a value edited in the panel reached .env and stopped there —
    # a silent no-op covering every injected family, CAPTCHA_* and the login rate
    # limits included. Sourcing .env puts those values in this process, which the
    # injector's child inherits; the same pattern __config_sync.sh uses for the same
    # two steps. Guarded because set -eu would otherwise abort the run on a bad line.
    if [ "$DRY_RUN" != "true" ] && [ -f .env ]; then
        set -a; . ./.env 2>/dev/null || true; set +a
    fi
    if [ -x ./scripts/__inject_config.sh ] || [ -f ./scripts/__inject_config.sh ]; then
        run_or_print "./scripts/__inject_config.sh"
    fi
}

# Bootstrap config.toml from the tracked example. $1 (section) is accepted
# for call-site compatibility and ignored — one config file, one bootstrap.
ensure_config_toml() {
    if [ ! -f "$CONFIG_TOML" ] && [ -f "$CONFIG_EXAMPLE" ]; then
        if [ "$DRY_RUN" = "true" ]; then
            echo "DRY-RUN: Would template $CONFIG_TOML from $CONFIG_EXAMPLE"
        else
            cp "$CONFIG_EXAMPLE" "$CONFIG_TOML"
            print_info "Templated $CONFIG_TOML from $CONFIG_EXAMPLE"
        fi
    fi
}

# read_toml_value <file> <section-header> <key> — prints the value
# (comment stripped, trimmed, dequoted); empty output when absent.
read_toml_value() {
    local toml_file=$1 section=$2 key=$3
    [ -f "$toml_file" ] || return 0
    awk -F= -v section="$section" -v k="$key" '
        { line = $0; sub(/[ \t\r]+$/, "", line); if (line == section) { insec = 1; next } }
        /^\[/ { insec = 0 }
        insec {
            p = $1; gsub(/[ \t]/, "", p)
            if (p == k) {
                v = $0; sub(/^[^=]*=/, "", v)
                sub(/[[:space:]]*#.*$/, "", v)
                gsub(/^[ \t]+|[ \t\r]+$/, "", v)
                gsub(/^"|"$/, "", v)
                print v
                exit
            }
        }
    ' "$toml_file" 2>/dev/null | tr -d '\r' || true
}

# Read KEY from [section] in config.toml ($1 = section header, e.g. "[core]").
get_var() {
    read_toml_value "$CONFIG_TOML" "$1" "$2"
}

# Default for KEY from [section] in the tracked config.toml.example.
get_default_for() {
    read_toml_value "$CONFIG_EXAMPLE" "$1" "$2"
}

get_status() {
    local key=$1 current=$2 default_val=$3
    if [ -z "$current" ]; then echo "MISSING"; return; fi
    if is_default_secret "$current"; then echo "DEFAULT"; return; fi
    if [ -n "$default_val" ] && [ "$current" = "$default_val" ]; then echo "DEFAULT"; return; fi
    if [ -z "$default_val" ] && [ "$current" = "" ]; then echo "MISSING"; return; fi
    echo "CUSTOM"
}

show_vars_table() {
    local use_tui=0
    if declare -F tui::tty_ok >/dev/null 2>&1 && tui::tty_ok 2>/dev/null; then use_tui=1; fi
    local header="Var\tCurrent\tDefault\tStatus\tSection"
    local rows=""
    local spec group section key type required default_cur current defval status cur_disp def_disp
    for spec in "${VAR_SPECS[@]}"; do
        IFS='|' read -r group section key type required default_cur <<<"$spec"
        current=$(get_var "$section" "$key")
        defval=$(get_default_for "$section" "$key")
        [ -z "$defval" ] && defval="$default_cur"
        status=$(get_status "$key" "$current" "$defval")
        cur_disp=$(mask_show "$key" "$current")
        def_disp=$(mask_show "$key" "$defval")
        rows+="${key}\t${cur_disp}\t${def_disp}\t${status}\t${section}"$'\n'
    done
    if [ "$use_tui" = "1" ]; then
        { echo -e "$header"; echo -e "$rows"; } | tui::table
    else
        printf "%-28s %-22s %-22s %-10s %s\n" "Var" "Current" "Default" "Status" "Section"
        printf "%-28s %-22s %-22s %-10s %s\n" "----------------------------" "----------------------" "----------------------" "----------" "--------------"
        while IFS=$'\t' read -r key cur def stat section_disp; do
            [ -z "$key" ] && continue
            printf "%-28s %-22s %-22s %-10s %s\n" "$key" "$cur" "$def" "$stat" "$section_disp"
        done <<<"$(echo -e "$rows")"
    fi
}

ask_var() {
    local section=$1 key=$2 type=$3 required=$4 default_spec=$5 fresh=$6
    local current default_val status cur_disp def_disp
    current=$(get_var "$section" "$key")
    default_val=$(get_default_for "$section" "$key")
    [ -z "$default_val" ] && default_val="$default_spec"
    status=$(get_status "$key" "$current" "$default_val")
    cur_disp=$(mask_show "$key" "$current")
    def_disp=$(mask_show "$key" "$default_val")
    if [ "$MODE" = "fix" ]; then
        needs_fix "$section" "$key" "$type" "$required" || { echo "$current"; return; }
        local gen=$(generate_for "$key" "$default_spec")
        [ -z "$gen" ] && gen="$default_val"
        echo "$gen"
        return
    fi
    if [ "$ASSUME_YES" = "1" ] || [ "${CMS_YES:-0}" = "1" ] || [ "$DRY_RUN" = "true" ]; then
        if [ -n "$current" ] && ! is_default_secret "$current"; then echo "$current"; return; fi
        local gen2=$(generate_for "$key" "$default_spec")
        echo "${gen2:-$default_val}"
        return
    fi
    local use_tui=0
    if declare -F tui::tty_ok >/dev/null 2>&1 && tui::tty_ok 2>/dev/null; then use_tui=1; fi
    if [ "$use_tui" = "1" ]; then
        tui::panel "$key" "Current: $cur_disp" "Default: $def_disp" "Status: $status" "Section: $section"
    else
        echo "  $key [current: $cur_disp] (default: $def_disp) Status: $status"
    fi
    prompt_var "$section" "$key" "$type" "$required" "$default_spec" "$fresh"
}


select_services() {
  local defaults="core admin contest worker infra tailscale rpc"
  if declare -F tui::choose_multi >/dev/null 2>&1; then
    SERVICES_SELECTED=$(tui::choose_multi \
      "Select services to configure on this node" \
      "core" "admin" "contest" "worker" "infra" "tailscale" "rpc")
  else
    echo "  Services [core,admin,contest,worker,infra,tailscale,rpc]: "
    read -r ans
    SERVICES_SELECTED="${ans:-$defaults}"
  fi
  SERVICES_SELECTED=" ${SERVICES_SELECTED//,/ } "
}

filter_specs() {
  ACTIVE_SPECS=()
  for spec in "${VAR_SPECS[@]}"; do
    IFS='|' read -r group section key type required default <<<"$spec"
    case "$group" in
      "Core & Network") service="core" ;;
      "Admin Panel")    service="admin" ;;
      "Contest")        service="contest" ;;
      "Worker")         service="worker" ;;
      "Infra & Monitoring") service="infra" ;;
      "Tailscale") service="tailscale" ;;
      "RPC") service="rpc" ;;
      *) service="none" ;;
    esac
    if [[ " $SERVICES_SELECTED " == *" $service "* ]]; then
      ACTIVE_SPECS+=("$spec")
    fi
  done
}

run_tui_vars_wizard() {
    select_services
    filter_specs
    local total=${#ACTIVE_SPECS[@]}
    print_step "Interactive variable review — ${total} vars (j/k move, e edit, c keep, a apply all, q quit)"
    show_vars_table
    declare -A __pending
    local spec group section key type required default
    for spec in "${ACTIVE_SPECS[@]}"; do
        IFS='|' read -r group section key type required default <<<"$spec"
        __pending["$key"]=$(get_var "$section" "$key")
    done
    while true; do
        echo ""
        local options=()
        for spec in "${ACTIVE_SPECS[@]}"; do
            IFS='|' read -r group section key type required default <<<"$spec"
            local cur; cur=$(get_var "$section" "$key")
            local def; def=$(get_default_for "$section" "$key"); [ -z "$def" ] && def="$default"
            local st; st=$(get_status "$key" "$cur" "$def")
            local cur_d
            cur_d=$(mask_show "$key" "$cur")
            options+=("${key} [${st}] ${cur_d} -> ${def} (${section})")
        done
        options+=(">>> APPLY ALL CONFIRMED <<<" ">>> QUIT WITHOUT SAVING <<<")
        local choice
        if ! choice=$(tui::choose "Select variable (j/k move, Enter act)" "${options[@]}"); then
            print_warning "Selection cancelled — staying in wizard."
            continue
        fi
        case "$choice" in
            ">>> APPLY ALL CONFIRMED <<<")
                if tui::confirm "Apply all confirmed values to config.toml?"; then
                    break
                fi
                ;;
            ">>> QUIT WITHOUT SAVING <<<")
                if tui::confirm "Quit without saving? Unconfirmed changes will be lost."; then
                    log_die "aborted by user" 0
                fi
                ;;
            *)
                local sel_key
                sel_key=$(echo "$choice" | awk '{print $1}')
                for spec in "${ACTIVE_SPECS[@]}"; do
                    IFS='|' read -r group section key type required default <<<"$spec"
                    if [ "$key" = "$sel_key" ]; then
                        CURRENT_GROUP="$group"
                        ensure_config_toml "$section"
                        local act
                        act=$(tui::choose "Action for $key ($section) — e edit / c keep / u default / q back" "e) edit value" "c) confirm keep" "u) update to default" "q) back") || break
                        case "$act" in
                            e* )
                                local newval
                                newval=$(prompt_var "$section" "$key" "$type" "$required" "$default" "$FRESH")
                                __pending["$key"]="$newval"
                                local cur0
                                cur0=$(get_var "$section" "$key")
                                if [ "$newval" = "$cur0" ] && [ "$FRESH" -eq 0 ]; then
                                    record_stat "$group" kept
                                else
                                    apply_var "$section" "$key" "$newval" changed
                                fi
                                ;;
                            c* )
                                record_stat "$group" kept
                                ;;
                            u* )
                                local def2
                                def2=$(get_default_for "$section" "$key"); [ -z "$def2" ] && def2="$default"
                                local gen
                                gen=$(generate_for "$key" "$default"); [ -z "$gen" ] && gen="$def2"
                                if [ -n "$gen" ]; then
                                    __pending["$key"]="$gen"
                                    apply_var "$section" "$key" "$gen" changed
                                else
                                    print_warning "No default/generator for $key — keeping current."
                                    record_stat "$group" kept
                                fi
                                ;;
                            *) : ;;
                        esac
                        show_vars_table
                        break
                    fi
                done
                ;;
        esac
    done
}

gen_hex32()  { openssl rand -hex 32 2>/dev/null || python3 -c 'import secrets; print(secrets.token_hex(16))'; }
gen_pw()     { openssl rand -base64 12 2>/dev/null | tr -d "=+/" | cut -c1-16; }
gen_live_ip(){ curl -s -4 --max-time 5 ifconfig.me 2>/dev/null || echo "127.0.0.1"; }
gen_docker_gid() { stat -c %g /var/run/docker.sock 2>/dev/null || echo "999"; }

is_secret_key() { [[ "$1" =~ (PASSWORD|SECRET|TOKEN|KEY) ]]; }

mask_show() {
    if is_secret_key "$1"; then
        local v="${2:-}"
        if [ -z "$v" ]; then echo "<empty>"; elif is_default_secret "$v"; then echo "<default-insecure>"; else echo "<hidden>"; fi
    else
        echo "${2:-<empty>}"
    fi
}

COUNT_CHANGED=0
COUNT_KEPT=0
COUNT_GENERATED=0
SIZING_SHOWN=0
GROUP_STATS=""

record_stat() {
    local group=$1 kind=$2
    case "$kind" in
        changed)   COUNT_CHANGED=$((COUNT_CHANGED+1)) ;;
        kept)      COUNT_KEPT=$((COUNT_KEPT+1)) ;;
        generated) COUNT_GENERATED=$((COUNT_GENERATED+1)) ;;
    esac
    GROUP_STATS+="${group}|${kind}"$'\n'
}

apply_var() {
    local section=$1 key=$2 value=$3 kind=$4
    if [ "$DRY_RUN" = "true" ]; then
        echo "DRY-RUN: Would update $section: $(is_secret_key "$key" && echo "${key}=<hidden>" || echo "${key}=${value}") [$kind]"
    else
        update_toml_var "$section" "$key" "$value"
        if is_secret_key "$key"; then
            print_success "$key: <hidden> [$kind]"
        else
            print_success "$key: ${value} [$kind]"
        fi
    fi
    record_stat "$CURRENT_GROUP" "$kind"
}

generate_for() {
    local key=$1 gen=$2
    case "$gen" in
        hex32)    gen_hex32 ;;
        rand_pw)  gen_pw ;;
        live_ip)  gen_live_ip ;;
        docker_gid) gen_docker_gid ;;
        mirror_public_ip) get_var "[core]" PUBLIC_IP ;;
        *) echo "" ;;
    esac
}

validate_value() {
    local type=$1 value=$2
    case "$type" in
        port)     is_positive_int "$value" ;;
        num)      case "$value" in ''|*[!0-9]*) return 1 ;; *) return 0 ;; esac ;;
        bool)     [[ "$value" == "true" || "$value" == "false" ]] ;;
        enum:*)   local opts="${type#enum:}"; [[ ",$opts," == *",$value,"* ]] ;;
        url)      [[ -z "$value" || "$value" == https://* || "$value" == http://* ]] ;;
        *)        return 0 ;;
    esac
}

prompt_var() {
    local section=$1 key=$2 type=$3 required=$4 default=$5 fresh=$6
    local current
    current=$(get_var "$section" "$key")
    local label
    label=$(mask_show "$key" "$current")
    local ans chosen gen_out eof=0
    pwarn() { print_warning "$1" >&2; }

    while :; do
        if is_secret_key "$key"; then
            if [ "$fresh" = "1" ]; then
                read -r -p "  ${key} [Enter=generate, g=generate, t=type]: " ans || { ans=""; eof=1; }
            else
                read -r -p "  ${key} current: ${label} — [Enter=keep] g=generate t=type: " ans || { ans=""; eof=1; }
            fi
            case "$ans" in
                "") if [ "$fresh" != "1" ] && [ -n "$current" ] && ! is_default_secret "$current"; then
                        echo "$current"; return
                    fi
                    gen_out=$(generate_for "$key" "$default")
                    echo "${gen_out:-$default}"
                    return ;;
                g|G) gen_out=$(generate_for "$key" "$default"); echo "${gen_out:-$default}"; return ;;
                t|T) read -r -s -p "  value: " typed; echo ""; echo "$typed" ;;
                *) pwarn "invalid choice"; continue ;;
            esac
            return
        fi

        if [ "$fresh" = "1" ]; then
            read -r -p "  ${key} [${default:-required}]: " ans || { ans=""; eof=1; }
        else
            read -r -p "  ${key} current: ${label} — [Enter=keep | new value]: " ans || { ans=""; eof=1; }
        fi
        local chosen="${ans:-$current}"
        if [ "$fresh" = "1" ] && [ -z "$ans" ]; then chosen="$default"; fi
        if [ -z "$chosen" ] && [ "$required" = "R" ]; then
            pwarn "$key is required — cannot be empty."
            if [ -n "$default" ]; then
                gen_out=$(generate_for "$key" "$default")
                chosen="${gen_out:-$default}"
            fi
            if [ -z "$chosen" ]; then
                if [ "$eof" = "1" ]; then break; fi
                continue
            fi
        fi
        if [ -n "$chosen" ] && ! validate_value "$type" "$chosen"; then
            pwarn "invalid value for $type: $chosen"
            if [ "$eof" = "1" ]; then break; fi
            continue
        fi
        break
    done
    echo "$chosen"
}

sizing_context() {
    local cms_data_dir cms_log_dir cms_cache_dir disk_path
    cms_data_dir=$(get_var "[core]" CMS_DATA_DIR)
    [ -z "$cms_data_dir" ] && cms_data_dir="/var/local/lib/cms"
    cms_log_dir=$(get_var "[core]" CMS_LOG_DIR)
    [ -z "$cms_log_dir" ] && cms_log_dir="/var/local/log/cms"
    cms_cache_dir=$(get_var "[core]" CMS_CACHE_DIR)
    [ -z "$cms_cache_dir" ] && cms_cache_dir="/var/local/cache/cms"
    disk_path=$(get_var "[infra]" DISK_PATH)
    [ -z "$disk_path" ] && disk_path="/host"
    local sect_paths=(
        "$cms_data_dir"
        "$cms_log_dir"
        "$cms_cache_dir"
        "$disk_path"
    )
    local has_info=0
    for path in "${sect_paths[@]}"; do
        if [ -d "$path" ] && command -v df >/dev/null 2>&1; then
            if [ "$has_info" = 0 ]; then
                echo ""
                print_step "Current disk usage (sizing context)"
                has_info=1
            fi
            df -h "$path" 2>/dev/null | tail -1 | awk '{printf "  %-30s %s used of %s (%s full)\n", "'"$path"'", $3, $2, $5}'
        fi
    done
}

walk_section() {
    local group=$1 section=$2
    CURRENT_GROUP="$group"
    echo ""
    print_step "$group  ($section)"
    if [[ "$group" == "Infra & Monitoring" ]] && [[ "$SIZING_SHOWN" -eq 0 ]]; then sizing_context; SIZING_SHOWN=1; fi
    ensure_config_toml "$section"
}

VAR_SPECS=(
  "Core & Network|[core]|COMPOSE_PROJECT_NAME|str||cms-docker"
  "Core & Network|[core]|PUBLIC_IP|str||live_ip"
  "Core & Network|[core]|INNER_IP|str||"
  "Core & Network|[core]|REMOTE_WORKERS_ENABLED|bool||false"
  "Core & Network|[core]|ACTIVE_DATABASE|str||default"
  "Database|[db_default]|POSTGRES_PORT_EXTERNAL|port||5432"
  "Database|[db_default]|POSTGRES_PORT|port||5432"
  "Database|[db_default]|POSTGRES_HOST|str||database"
  "Database|[db_default]|POSTGRES_HOST_AUTH_METHOD|str||md5"
  "Database|[db_default]|POSTGRES_DB|str||cmsdb"
  "Database|[db_default]|POSTGRES_USER|str||cmsuser"
  "Database|[db_default]|POSTGRES_PASSWORD|secret||rand_pw"
  "Database|[db_default]|POSTGRES_BACKUP_PASSWORD|secret||rand_pw"
  "Core & Network|[core]|CMS_SECRET_KEY|secret||hex32"
  "Core & Network|[core]|CMS_DOMAIN|str||cms.local"
  "Core & Network|[core]|CMS_SOURCE_URL|url||https://github.com/champyod/cms-docker"
  "Core & Network|[core]|CMS_CONFIG|str||/usr/local/etc/cms.toml"
  "Core & Network|[core]|CMS_RANKING_URL|str||"
  "Core & Network|[core]|CMS_LOG_DIR|str||/var/local/log/cms"
  "Core & Network|[core]|CMS_CACHE_DIR|str||/var/local/cache/cms"
  "Core & Network|[core]|CMS_DATA_DIR|str||/var/local/lib/cms"
  "Core & Network|[core]|APT_MIRROR|str||archive.ubuntu.com"
  "Core & Network|[core]|IMG_TAG|str||unpinned"
  "Core & Network|[core]|LOG_SERVICE_SHARD|num||0"
  "Core & Network|[core]|RESOURCE_SERVICE_SHARD|num||0"
  "Core & Network|[core]|SCORING_SERVICE_SHARD|num||0"
  "Core & Network|[core]|EVALUATION_SERVICE_SHARD|num||0"
  "Core & Network|[core]|PROXY_SERVICE_SHARD|num||0"
  "Core & Network|[core]|CHECKER_SERVICE_SHARD|num||0"
  "Core & Network|[core]|APT_PORTS_MIRROR|str||ports.ubuntu.com"
  "Core & Network|[core]|BASE_IMAGE|str||ubuntu:noble"
  "Core & Network|[core]|DB_BIND_IP|str||127.0.0.1"
  "Core & Network|[core]|CERT_EMAIL|str||"
  "Core & Network|[core]|ACME_CERTBOT_IMAGE|str||certbot/certbot"
  "Core & Network|[core]|TLS_CERTRESOLVER|str||letsencrypt"
  "Admin Panel|[admin]|DEPLOYMENT_TYPE|enum:img,src||img"
  "Admin Panel|[admin]|ADMIN_NEXT_PORT_EXTERNAL|port||8891"
  "Admin Panel|[admin]|ADMIN_PORT_EXTERNAL|port||8889"
  "Admin Panel|[admin]|ADMIN_BIND_IP|str||127.0.0.1"
  "Admin Panel|[admin]|ADMIN_NEXT_BIND_IP|str||127.0.0.1"
  "Admin Panel|[admin]|ADMIN_LISTEN_PORT|port||8889"
  "Admin Panel|[admin]|ADMIN_DOMAIN|str||admin.cms.local"
  "Admin Panel|[admin]|ADMIN_NEXT_DOMAIN|str||admin-next.cms.local"
  "Admin Panel|[admin]|RANKING_PORT_EXTERNAL|port||8890"
  "Admin Panel|[admin]|RANKING_BIND_IP|str||127.0.0.1"
  "Admin Panel|[admin]|RANKING_LISTEN_PORT|port||8890"
  "Admin Panel|[admin]|RANKING_BIND_ADDRESS|str||0.0.0.0"
  "Admin Panel|[admin]|RANKING_SHARD|num||0"
  "Admin Panel|[admin]|RANKING_DOMAIN|str||ranking.cms.local"
  "Admin Panel|[admin]|RANKING_TRUSTED_PROXIES|str||"
  "Admin Panel|[admin]|RANKING_SESSION_SECRET|secret||hex32"
  "Admin Panel|[admin]|ADMIN_COOKIE_DURATION|num||36000"
  "Admin Panel|[admin]|AUTH_SECRET|secret||hex32"
  "Admin Panel|[admin]|ADMIN_LOGIN_PASSWORD|secret||hex32"
  "Admin Panel|[admin]|ADMIN_READ_PASSWORD|secret||hex32"
  "Admin Panel|[admin]|ADMIN_SECURITY_PASSWORD|secret||hex32"
  "Admin Panel|[admin]|ADMIN_MIGRATE_PASSWORD|secret||hex32"
  "Admin Panel|[admin]|COOKIE_SECURE|bool||true"
  "Admin Panel|[admin]|CAPTCHA_ENABLED|enum:0,1||0"
  "Admin Panel|[admin]|CAPTCHA_PROVIDER|enum:turnstile,hcaptcha||turnstile"
  "Admin Panel|[admin]|CAPTCHA_SITE_KEY|str||"
  "Admin Panel|[admin]|CAPTCHA_SECRET_KEY|secret||"
  "Admin Panel|[admin]|CAPTCHA_PROVIDERS|str||"
  "Admin Panel|[admin]|CAPTCHA_TURNSTILE_SITE_KEY|str||"
  "Admin Panel|[admin]|CAPTCHA_TURNSTILE_SECRET_KEY|secret||"
  "Admin Panel|[admin]|CAPTCHA_HCAPTCHA_SITE_KEY|str||"
  "Admin Panel|[admin]|CAPTCHA_HCAPTCHA_SECRET_KEY|secret||"
  "Admin Panel|[admin]|CAPTCHA_RECAPTCHA_SITE_KEY|str||"
  "Admin Panel|[admin]|CAPTCHA_RECAPTCHA_SECRET_KEY|secret||"
  "Admin Panel|[admin]|CAPTCHA_THRESHOLD|num||3"
  "Admin Panel|[admin]|CAPTCHA_BAN_THRESHOLD|num||5"
  # Login counters in the shared redis-rate-limit instance. Named apart from
  # REDIS_HOST/REDIS_RATE_LIMIT (the nginx limit_req store) so turning the nginx
  # layer on cannot drag the Python login counters into the same switch: they
  # answer different requests and nginx's limit_req is deliberately untouched.
  "Admin Panel|[admin]|LOGIN_RATE_LIMIT_REDIS_ENABLED|enum:0,1||0"
  "Admin Panel|[admin]|LOGIN_RATE_LIMIT_REDIS_HOST|str||redis-rate-limit"
  "Admin Panel|[admin]|LOGIN_RATE_LIMIT_REDIS_PORT|port||6379"
  "Admin Panel|[admin]|PER_USER_LIMIT|num||1"
  "Admin Panel|[admin]|REDIS_HOST|str||redis-rate-limit"
  "Admin Panel|[admin]|REDIS_PORT|port||6379"
  "Admin Panel|[admin]|REDIS_RATE_LIMIT|num||0"
  "Admin Panel|[admin]|SOCKET_PROXY|enum:0,1||0"
  "Admin Panel|[admin]|MONITOR_ENHANCED|enum:0,1||0"
  "Admin Panel|[admin]|RANKING_LOGO_PATH|str||"
  "Admin Panel|[admin]|CMS_RANKING_LIB_DIR|str||/var/local/lib/cms/ranking"
  "Admin Panel|[admin]|DOMAIN_NGINX_HTTP_PORT|port||80"
  "Admin Panel|[admin]|DOMAIN_NGINX_HTTPS_PORT|port||443"
  "Admin Panel|[admin]|RANKING_AUTH_DIRECTIVES|str||"
  "Admin Panel|[admin]|CONTEST_ROUTE_PATH|str||/"
  "Admin Panel|[admin]|ADMIN_ROUTE_PATH|str||/admin"
  "Admin Panel|[admin]|ADMIN_CLASSIC_ROUTE_PATH|str||/classic"
  "Admin Panel|[admin]|PRIMARY_CLASSIC_ROUTE_PATH|str||"
  "Admin Panel|[admin]|RANKING_ROUTE_PATH|str||/ranking"
  "Admin Panel|[admin]|OJ_ROUTE_PATH|str||"
  "Admin Panel|[admin]|OJ_UPSTREAM|str||"
  "Admin Panel|[admin]|CONTEST_UPSTREAM|str||cms-contest-web-server"
  "Admin Panel|[admin]|ADMIN_PANEL_COLOUR|enum:a,b||a"
  "Admin Panel|[admin]|ADMIN_CLASSIC_UPSTREAM|str||cms-admin-web-server"
  "Admin Panel|[admin]|RANKING_UPSTREAM|str||cms-ranking-web-server"
  "Admin Panel|[admin]|ADMIN_NEXT_LISTEN_PORT|port||3000"
  "Contest|[contest]|CONTEST_ID|num||1"
  "Contest|[contest]|CONTEST_DOMAIN|str||cms.local"
  "Contest|[contest]|CONTEST_LISTEN_PORT|port||8888"
  "Contest|[contest]|CONTEST_BIND_IP|str||127.0.0.1"
  "Contest|[contest]|ACTIVE_CONTEST_PORT|port||8888"
  "Contest|[contest]|SECRET_KEY|secret||hex32"
  "Contest|[contest]|COOKIE_DURATION|num||10800"
  "Contest|[contest]|NUM_PROXIES_USED|num||1"
  "Contest|[contest]|FORWARDED_TRUST_MARKER|secret||random"
  "Contest|[contest]|MAX_SUBMISSION_LENGTH|num||100000"
  "Contest|[contest]|MAX_INPUT_LENGTH|num||5000000"
  "Contest|[contest]|SUBMIT_LOCAL_COPY|bool||true"
  "Contest|[contest]|TESTS_LOCAL_COPY|bool||true"
  "Contest|[contest]|CONTEST_WEB_CPU_LIMIT|str||2"
  "Contest|[contest]|CONTEST_WEB_MEMORY_LIMIT|str||2G"
  "Contest|[contest]|ENABLE_TLS|bool||false"
  "Contest|[contest]|CONTEST_PORT_EXTERNAL|port||8888"
  "Contest|[contest]|CONTEST_WEB_SERVER_SHARD|num||0"
  "Contest|[contest]|CONTEST_WEB_CPU_RESERVATION|str||0.1"
  "Contest|[contest]|CONTEST_WEB_MEMORY_RESERVATION|str||256M"
  "Contest|[contest]|NGINX_BIND_IP|str||"
  "Contest|[contest]|NGINX_HTTP_PORT|port||80"
  "Contest|[contest]|NGINX_HTTPS_PORT|port||443"
  "Contest|[contest]|NGINX_EXTERNAL_PORT|port||80"
  "Contest|[contest]|OJ_DOMAIN|str||"
  "Contest|[contest]|OJ_BACKEND_PORT|port||9000"
  "Worker|[worker]|CORE_SERVICES_HOST|str||mirror_public_ip"
  "Worker|[worker]|WORKER_SHARD|num||0"
  "Worker|[worker]|WORKER_NAME|str||worker-0"
  "Worker|[worker]|WORKER_PORT|port||26000"
  "Worker|[worker]|WORKER_BIND_ADDR|str||0.0.0.0"
  "Worker|[worker]|WORKER_REPLICAS|num||1"
  "Worker|[worker]|WORKER_CPU_LIMIT|str||2"
  "Worker|[worker]|WORKER_MEMORY_LIMIT|str||2G"
  "Worker|[worker]|WORKER_CPU_RESERVATION|str||1"
  "Worker|[worker]|WORKER_MEMORY_RESERVATION|str||1G"
  "Worker|[worker]|ISOLATE_CGROUP_CONTROL|enum:0,1||1"
  "Worker|[worker]|ISOLATE_CGROUP_PATH|str||/sys/fs/cgroup/cms-isolate"
  "Worker|[worker]|KEEP_SANDBOX|bool||false"
  "Worker|[worker]|MAX_FILE_SIZE|num||1048576"
  "Infra & Monitoring|[infra]|DISCORD_WEBHOOK_URL|url||"
  "Infra & Monitoring|[infra]|DISCORD_ROLE_ID|str||"
  "Infra & Monitoring|[infra]|MONITOR_CPU_THRESHOLD|num||80"
  "Infra & Monitoring|[infra]|MONITOR_MEM_THRESHOLD|num||80"
  "Infra & Monitoring|[infra]|MONITOR_DISK_THRESHOLD|num||80"
  "Infra & Monitoring|[infra]|MONITOR_INTERVAL|num||10"
  "Infra & Monitoring|[infra]|DOCKER_GID|num||docker_gid"
  "Infra & Monitoring|[infra]|DOCKER_UID|num||1000"
  "Infra & Monitoring|[infra]|DISK_PATH|str||/host"
  "Infra & Monitoring|[infra]|BACKUP_INTERVAL_MINS|num||1440"
  "Infra & Monitoring|[infra]|BACKUP_MAX_COUNT|num||50"
  "Infra & Monitoring|[infra]|BACKUP_MAX_AGE_DAYS|num||10"
  "Infra & Monitoring|[infra]|BACKUP_MAX_SIZE_GB|num||5"
  "Admin Panel|[admin]|BACKUP_DIR|str||/app/backups"
  "Admin Panel|[admin]|DOMAIN_NAME|str||cms.local"
  "Admin Panel|[admin]|CERT_LINEAGE_DOMAIN|str||"
  "Admin Panel|[admin]|DOMAIN_NGINX_BIND_IP|str||"
  "Admin Panel|[admin]|DOMAIN_CERT_METHOD|str||letsencrypt"
  "Admin Panel|[admin]|AUTO_RETRY|enum:0,1||0"
  "Admin Panel|[admin]|CERT_RETRY_ATTEMPTS|num||8"
  "Admin Panel|[admin]|CERT_RETRY_INTERVAL|num||15"
  "Admin Panel|[admin]|CERT_RETRY_FOREVER|enum:0,1||0"
  "Admin Panel|[admin]|EXTRA_DOMAINS|str||"
  "Admin Panel|[admin]|DEPLOY_HOOK|str||"
  "Admin Panel|[admin]|LE_STAGING|enum:0,1||0"
  "Admin Panel|[admin]|FORCE_RENEWAL|enum:0,1||0"
  "Admin Panel|[admin]|WAIT_PORT80_TIMEOUT|num||0"
  "Admin Panel|[admin]|BACKUP_CERTS|enum:0,1||0"
  "Admin Panel|[admin]|USE_LOCK|enum:0,1||0"
  "Admin Panel|[admin]|AUTO_RENEW|enum:0,1||0"
  "Admin Panel|[admin]|CERT_RETRY_INTERVAL_CAP|num||120"
  "Admin Panel|[admin]|ACME_CHALLENGE|enum:http-01,dns-01,tls-alpn-01||http-01"
  "Admin Panel|[admin]|ACME_CLIENT|enum:certbot,lego||certbot"
  "Admin Panel|[admin]|ACME_CA|enum:letsencrypt,letsencrypt-staging,zerossl,buypass,custom||letsencrypt"
  "Admin Panel|[admin]|ACME_DIRECTORY_URL|str||"
  "Admin Panel|[admin]|ACME_DNS_PROVIDER|str||"
  "Admin Panel|[admin]|ACME_CREDENTIALS_PATH|str|/etc/acme-credentials|"
  "Admin Panel|[admin]|ACME_DNS_CREDENTIALS_FILE|str||"
  "Admin Panel|[admin]|ACME_TLS_ALPN_ADDRESS|str||:443"
  "Admin Panel|[admin]|ACME_LEGO_IMAGE|str||goacme/lego:v5.5.2"
  "Admin Panel|[admin]|ACME_HTTP01_ON_443|enum:0,1||0"
  "Admin Panel|[admin]|ACME_HANDOVER_TIMEOUT|num||60"
  "Admin Panel|[admin]|ACME_RENEW_AT_UTC|str||03:00"
  "Admin Panel|[admin]|ACME_RENEW_BEFORE_DAYS|num||7"
  "Admin Panel|[admin]|CERT_NOTIFY_ENABLED|enum:0,1||1"
  "Admin Panel|[admin]|HSTS_MAX_AGE|num||31536000"
  "Admin Panel|[admin]|HSTS_PRELOADED|enum:0,1||0"
  "Admin Panel|[admin]|MAX_TESTCASE_UPLOAD_BYTES|num||52428800"
  "Admin Panel|[admin]|MAX_TESTCASE_FILE_BYTES|num||2097152"
  "Admin Panel|[admin]|MAX_LOGO_UPLOAD_BYTES|num||5242880"
  "Admin Panel|[admin]|MAX_AVATAR_UPLOAD_BYTES|num||2097152"
  "Admin Panel|[admin]|MAX_STATEMENT_UPLOAD_BYTES|num||10485760"
  "Admin Panel|[admin]|MAX_ATTACHMENT_UPLOAD_BYTES|num||10485760"
  "Admin Panel|[admin]|CMS_ADMIN_API_INTERNAL_URL|str||http://cms-admin-api:8889"
  "Admin Panel|[admin]|NEXT_PUBLIC_BASE_PATH|str||"
  "Admin Panel|[admin]|SESSION_COOKIE_NAME|str||session"
  "Admin Panel|[admin]|EVALUATION_RPC_TARGET|str||"
  "Infra & Monitoring|[infra]|OFFSITE_TAILNET_NODE|str||"
  "Infra & Monitoring|[infra]|OFFSITE_ENCRYPT_KEY|secret||"
  "Infra & Monitoring|[infra]|OFFSITE_BACKUP_PATH|str||/var/local/backups/cms"
  "Infra & Monitoring|[infra]|BACKUP_STALE_HOURS|num||26"
  "Infra & Monitoring|[infra]|PROMETHEUS_URL|url||http://prometheus:9090"
  "Infra & Monitoring|[infra]|SECURITY_SIGNAL_INTERVAL_SECONDS|num||30"
  "Infra & Monitoring|[infra]|SECURITY_SIGNAL_PROMETHEUS_TIMEOUT_MS|num||1500"
  "Infra & Monitoring|[infra]|SECURITY_STALENESS_CACHE_MS|num||15000"
  "Infra & Monitoring|[infra]|AUDIT_RETENTION_INTERVAL_SECS|num||86400"
  "Infra & Monitoring|[infra]|EXPOSURE_RECONCILE_INTERVAL_SECS|num||60"
  "Infra & Monitoring|[infra]|MONITORING_ENABLED|enum:0,1||0"
  "Infra & Monitoring|[infra]|PROMETHEUS_PORT|port||9090"
  "Infra & Monitoring|[infra]|PROMETHEUS_BIND_IP|str||127.0.0.1"
  "Infra & Monitoring|[infra]|GRAFANA_PORT|port||3001"
  "Infra & Monitoring|[infra]|GRAFANA_BIND_IP|str||127.0.0.1"
  "Infra & Monitoring|[infra]|FUNNEL_BIND_IP|str||127.0.0.1"
  "Infra & Monitoring|[infra]|GRAFANA_ADMIN_USER|str||admin"
  "Infra & Monitoring|[infra]|GRAFANA_PASSWORD|secret||admin"
  "Infra & Monitoring|[infra]|GRAFANA_ROOT_URL|url||http://localhost:3001/"
  "Infra & Monitoring|[infra]|SECURITY_ENABLED|enum:0,1||0"
  "Infra & Monitoring|[infra]|SECURITY_HOST|str||"
  "Infra & Monitoring|[infra]|PANEL_URL|url||http://admin-panel-next:3000"
  "Infra & Monitoring|[infra]|SECURITY_FEED_TOKEN|secret||"
  "Infra & Monitoring|[infra]|SECURITY_SCAN_SCHEDULE|str||0 3 * * *"
  "Infra & Monitoring|[infra]|DAST_TARGET|url||https://contest.cms.local"
  "Infra & Monitoring|[infra]|DAST_AT_UTC|str||02:20"
  "Infra & Monitoring|[infra]|DAST_MINUTES|num||20"
  "Infra & Monitoring|[infra]|DIUN_WATCH_SCHEDULE|str||0 */6 * * *"
  "Infra & Monitoring|[infra]|SECURITY_BRIDGE_PORT|port||8099"
  "Infra & Monitoring|[infra]|SECURITY_BRIDGE_BIND_IP|str||127.0.0.1"
  "Infra & Monitoring|[infra]|RENOVATE_TOKEN|secret||"
  "Infra & Monitoring|[infra]|RENOVATE_REPOSITORIES|str||"
  "Infra & Monitoring|[infra]|RENOVATE_INTERVAL_SECONDS|num||86400"
  "Infra & Monitoring|[infra]|RENOVATE_LOG_LEVEL|enum:debug,info,warn,error||info"
  
  "Infra & Monitoring|[infra]|CAA_ENABLED|enum:0,1||0"
  "Infra & Monitoring|[infra]|CAA_ISSUER|str||letsencrypt.org"
  "Infra & Monitoring|[infra]|DNSSEC_ENABLED|enum:0,1||0"
  "Infra & Monitoring|[infra]|CLOUDFLARE_API_TOKEN|secret||"
  "Infra & Monitoring|[infra]|HSM_ENABLED|enum:0,1||0"
  "Infra & Monitoring|[infra]|HSM_KEY_LABEL|str||grader-privkey"
  "Infra & Monitoring|[infra]|HSM_MODULE|str||softhsm"
  "Infra & Monitoring|[infra]|HSM_PIN|secret||"
  "Core & Network|[core]|MTLS_WORKERS_ENABLED|enum:0,1||0"
  "Core & Network|[core]|MTLS_CA_CERT|str||config/mtls/ca.pem"
  "Core & Network|[core]|MTLS_WORKER_CERT|str||config/mtls/worker.pem"
  "Core & Network|[core]|MTLS_WORKER_KEY|str||config/mtls/worker-key.pem"
  "RPC|[rpc]|RPC_SECRET|secret||hex32"
  "RPC|[rpc]|RPC_ALLOW_BACKDOOR|bool||false"
  "Infra & Monitoring|[infra]|VAULT_ADDR|url||http://vault:8200"
  "Infra & Monitoring|[infra]|VAULT_ENABLED|enum:0,1||0"
  "Infra & Monitoring|[infra]|VAULT_PATH|str||secret/cms"
  "Infra & Monitoring|[infra]|VAULT_TOKEN|secret||"
  "Infra & Monitoring|[infra]|WAF_ANOMALY_INBOUND|num||5"
  "Infra & Monitoring|[infra]|WAF_ANOMALY_OUTBOUND|num||4"
  "Infra & Monitoring|[infra]|WAF_BIND_IP|str||127.0.0.1"
  "Infra & Monitoring|[infra]|WAF_BACKEND|str||http://grader-nginx-proxy:80"
  "Infra & Monitoring|[infra]|PROXY_MAX_BODY_SIZE|str||100M"
  "Infra & Monitoring|[infra]|PROXY_MODE|enum:caddy,external||caddy"
  "Infra & Monitoring|[infra]|UPSTREAM_TRUSTED_PROXIES|str||"
  "Infra & Monitoring|[infra]|CROWDSEC_BOUNCER_KEY|secret||hex32"
  "Infra & Monitoring|[infra]|SERVER_TOKENS_OFF|enum:0,1||1"
  "Infra & Monitoring|[infra]|OCSP_STAPLING|enum:0,1||1"
  "Infra & Monitoring|[infra]|CSP_ENABLED|enum:0,1||0"
  "Infra & Monitoring|[infra]|CSP_MODE|enum:report-only,enforce||report-only"
  "Infra & Monitoring|[infra]|CSP_REPORT_URI|str||"
  "Infra & Monitoring|[infra]|CSP_DEFAULT_SRC|str||'self'"
  "Infra & Monitoring|[infra]|CSP_SCRIPT_SRC|str||'self'"
  "Infra & Monitoring|[infra]|CSP_STYLE_SRC|str||'self' 'unsafe-inline'"
  "Infra & Monitoring|[infra]|CSP_IMG_SRC|str||'self' data:"
  "Infra & Monitoring|[infra]|CSP_FONT_SRC|str||'self'"
  "Infra & Monitoring|[infra]|CSP_CONNECT_SRC|str||'self'"
  "Infra & Monitoring|[infra]|CSP_OBJECT_SRC|str||'none'"
  "Infra & Monitoring|[infra]|CSP_BASE_URI|str||'self'"
  "Infra & Monitoring|[infra]|CSP_FORM_ACTION|str||'self'"
  "Infra & Monitoring|[infra]|CSP_FRAME_ANCESTORS|str||'self'"
  "Infra & Monitoring|[infra]|WAF_ENABLED|enum:0,1||0"
  "Infra & Monitoring|[infra]|WAF_PARANOIA|num||1"
  "Infra & Monitoring|[infra]|WAF_PORT|port||8080"
  "Infra & Monitoring|[infra]|WAF_RULE_ENGINE|str||DetectionOnly"
  "Infra & Monitoring|[infra]|WAF_RESP_BODY_ACCESS|enum:Off,On,Force,Rejected||Off"
    "Infra & Monitoring|[infra]|CMS_LOG_MAX_AGE_DAYS|num||7"
  "Infra & Monitoring|[infra]|CMS_LOG_MAX_SIZE_GB|num||5"
  "Infra & Monitoring|[infra]|CMS_LOG_PRUNE_INTERVAL_MINS|num||60"
  "Infra & Monitoring|[infra]|FUNNEL_ENABLED|bool||false"
  "Infra & Monitoring|[infra]|FUNNEL_REALM|str||CMS restricted"
  "Infra & Monitoring|[infra]|FUNNEL_CONTEST_LISTEN|port||8443"
  "Infra & Monitoring|[infra]|FUNNEL_PANEL_LISTEN|port||8892"
  "Infra & Monitoring|[infra]|FUNNEL_RANKING_LISTEN|port||8893"
  "Infra & Monitoring|[infra]|VAULT_BIND_IP|str||127.0.0.1"
  "Infra & Monitoring|[infra]|VAULT_PORT|port||8200"
  "Tailscale|[tailscale]|TAILSCALE_AUTHKEY|secret||"
  "Tailscale|[tailscale]|TAILSCALE_HOSTNAME|str||cms-contest"
  "Tailscale|[tailscale]|TS_HTTPS_PANEL|port||8843"
  "Tailscale|[tailscale]|TS_HTTPS_CLASSIC|port||8844"
  "Tailscale|[tailscale]|TS_HTTPS_RANKING|port||8845"
)

needs_fix() {
    local section=$1 key=$2 type=$3 required=$4
    local current
    current=$(get_var "$section" "$key")
    if [ -z "$current" ]; then
        [ "$required" = "R" ] && return 0
        return 1
    fi
    if is_secret_key "$key" && is_default_secret "$current"; then return 0; fi
    validate_value "$type" "$current" || return 0
    return 1
}

run_fix_mode() {
    print_step "Fix Mode (non-interactive)"
    local unfixable=0 last_group=""
    for spec in "${VAR_SPECS[@]}"; do
        IFS='|' read -r group section key type required default <<<"$spec"
        if [[ "$group" != "$last_group" ]]; then
            echo ""
            print_step "$group  ($section)"
            last_group="$group"
            CURRENT_GROUP="$group"
        fi
        needs_fix "$section" "$key" "$type" "$required" || { record_stat "$group" kept; continue; }
        local newval
        newval=$(generate_for "$key" "$default")
        if [ -z "$newval" ]; then
            newval="$default"
        fi
        if [ -z "$newval" ]; then
            print_error "$key ($section): unfixable — no generator and no default"
            unfixable=1
            continue
        fi
        if ! validate_value "$type" "$newval"; then
            print_error "$key ($section): generated value failed validation: $newval"
            unfixable=1
            continue
        fi
        apply_var "$section" "$key" "$newval" generated
    done
    print_summary
    exit $unfixable
}

print_summary() {
    echo ""
    echo "================= UPDATE SUMMARY ================="
    printf '  %-14s %s\n' "changed:"   "$COUNT_CHANGED"
    printf '  %-14s %s\n' "kept:"      "$COUNT_KEPT"
    printf '  %-14s %s\n' "generated:" "$COUNT_GENERATED"
    echo "--------------------------------------------------"
    local seen="" group
    while IFS= read -r row; do
        [ -z "$row" ] && continue
        group="${row%%|*}"
        if [[ ",$seen," != *",$group,"* ]]; then
            seen="${seen}${seen:+,}$group"
            local c=0 k=0 g=0 r
            while IFS= read -r r; do
                [[ "${r%%|*}" == "$group" ]] || continue
                case "${r#*|}" in changed) c=$((c+1));; kept) k=$((k+1));; generated) g=$((g+1));; esac
            done <<<"$GROUP_STATS"
            printf '  %-24s changed:%-3s kept:%-3s generated:%-3s\n' "$group" "$c" "$k" "$g"
        fi
    done <<<"$GROUP_STATS"
    echo "=================================================="
}

if [ "$MODE" = "update-server" ]; then
    run_update_mode
fi

if [ "$MODE" = "fix" ]; then
    run_fix_mode
fi

FRESH=0
[ "$MODE" = "fresh" ] && FRESH=1

echo ""
echo "==============================================="
if [ "$FRESH" -eq 1 ]; then
    echo " CMS configuration — fresh setup walk"
else
    echo " CMS configuration — update wizard"
fi
echo "==============================================="
[ -t 0 ] || print_warning "stdin is not a tty — answers will be read from input stream."

if [ "$DRY_RUN" = "true" ]; then
    echo ""
    print_step "Variable overview (dry-run) — no writes will occur"
    show_vars_table
    echo ""
fi

if declare -F tui::tty_ok >/dev/null 2>&1 && tui::tty_ok 2>/dev/null && [ "$MODE" != "fix" ] && [ "$DRY_RUN" != "true" ]; then
    run_tui_vars_wizard
else
    if [ "$DRY_RUN" != "true" ] && [ "$MODE" != "fix" ]; then
        echo ""
        print_step "Variable overview — confirm each var before any write"
        show_vars_table
        echo ""
        print_info "You will be asked per-var: [e]dit / [k]eep / [c]onfirm — bulk 'a' not yet, answer each."
        echo ""
    fi
    LAST_GROUP=""
    for spec in "${VAR_SPECS[@]}"; do
        IFS='|' read -r group section key type required default <<<"$spec"
        if [[ "$group" != "$LAST_GROUP" ]]; then
            walk_section "$group" "$section"
            LAST_GROUP="$group"
        fi
        newval=$(ask_var "$section" "$key" "$type" "$required" "$default" "$FRESH")
        cur_val=$(get_var "$section" "$key")
        if [ "$newval" = "$cur_val" ] && [ "$FRESH" -eq 0 ]; then
            record_stat "$group" kept
            continue
        fi
        apply_var "$section" "$key" "$newval" changed
    done
fi

print_summary

if [ "$(get_var "[infra]" PROXY_MODE)" = "external" ] && [ -x "scripts/__edge.sh" ]; then
    echo ""
    bash scripts/__edge.sh contract
fi
