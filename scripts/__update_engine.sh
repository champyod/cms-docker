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
# shellcheck source=/dev/null
source "${SCRIPT_DIR}/__lib/config_spec.sh"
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
    local spec decision group section key type required default_cur generator swap why reader writer
    local current defval status cur_disp def_disp
    for spec in "${VAR_SPECS[@]}"; do
        IFS=$'\037' read -r decision group section key type required default_cur generator swap why reader writer <<<"$spec"
        current=$(get_var "$section" "$key")
        defval=$(get_default_for "$section" "$key")
        [ -z "$defval" ] && defval="$default_cur"
        [ "$generator" != "none" ] && defval="<generated:$generator>"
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
    local section=$1 key=$2 type=$3 required=$4 default_spec=$5 generator=$6 why=$7 fresh=$8
    local current default_val status cur_disp def_disp
    current=$(get_var "$section" "$key")
    default_val=$(get_default_for "$section" "$key")
    [ -z "$default_val" ] && default_val="$default_spec"
    [ "$generator" != "none" ] && default_val="<generated:$generator>"
    status=$(get_status "$key" "$current" "$default_val")
    cur_disp=$(mask_show "$key" "$current")
    def_disp=$(mask_show "$key" "$default_val")
    if [ "$MODE" = "fix" ]; then
        needs_fix "$section" "$key" "$type" "$required" || { echo "$current"; return; }
        local gen=$(generate_for "$key" "$generator")
        [ -z "$gen" ] && gen="$default_val"
        echo "$gen"
        return
    fi
    if [ "$ASSUME_YES" = "1" ] || [ "${CMS_YES:-0}" = "1" ] || [ "$DRY_RUN" = "true" ]; then
        if [ -n "$current" ] && ! is_default_secret "$current"; then echo "$current"; return; fi
        local gen2=$(generate_for "$key" "$generator")
        echo "${gen2:-$default_val}"
        return
    fi
    local use_tui=0
    if declare -F tui::tty_ok >/dev/null 2>&1 && tui::tty_ok 2>/dev/null; then use_tui=1; fi
    if [ "$use_tui" = "1" ]; then
        # WHY >&2 on every display line here: ask_var's stdout is the value the caller captures.
        tui::panel "$key" "$why" "Current: $cur_disp" "Default: $def_disp" "Status: $status" "Section: $section" >&2
    else
        # WHY the why line is printed before the prompt: the old walk asked "KEY [default]:" and left
        # the operator to guess what the key did. The sentence is the spec's, not a second copy.
        # WHY stderr: ask_var's stdout is the answer the caller captures, so a hint printed there
        # would become the value written into config.toml.
        [ -n "$why" ] && echo "  ↳ $why" >&2
        echo "  $key [current: $cur_disp] (default: $def_disp) Status: $status" >&2
    fi
    prompt_var "$section" "$key" "$type" "$required" "$default_spec" "$generator" "$fresh"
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
    IFS=$'\037' read -r decision group section key type required default generator swap why reader writer <<<"$spec"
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
        IFS=$'\037' read -r decision group section key type required default generator swap why reader writer <<<"$spec"
        __pending["$key"]=$(get_var "$section" "$key")
    done
    while true; do
        echo ""
        local options=()
        for spec in "${ACTIVE_SPECS[@]}"; do
            IFS=$'\037' read -r decision group section key type required default generator swap why reader writer <<<"$spec"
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
                    IFS=$'\037' read -r decision group section key type required default generator swap why reader writer <<<"$spec"
                    if [ "$key" = "$sel_key" ]; then
                        CURRENT_GROUP="$group"
                        ensure_config_toml "$section"
                        local act
                        act=$(tui::choose "Action for $key ($section) — e edit / c keep / u default / q back" "e) edit value" "c) confirm keep" "u) update to default" "q) back") || break
                        case "$act" in
                            e* )
                                local newval
                                newval=$(prompt_var "$section" "$key" "$type" "$required" "$default" "$generator" "$FRESH")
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
                                gen=$(generate_for "$key" "$generator"); [ -z "$gen" ] && gen="$def2"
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
    local section=$1 key=$2 type=$3 required=$4 default=$5 generator=$6 fresh=$7
    local current
    current=$(get_var "$section" "$key")
    local label hint="$default"
    label=$(mask_show "$key" "$current")
    [ "$generator" != "none" ] && hint="<generated:$generator>"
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
                    gen_out=$(generate_for "$key" "$generator")
                    echo "${gen_out:-$default}"
                    return ;;
                g|G) gen_out=$(generate_for "$key" "$generator"); echo "${gen_out:-$default}"; return ;;
                t|T) read -r -s -p "  value: " typed; echo ""; echo "$typed" ;;
                *) pwarn "invalid choice"; continue ;;
            esac
            return
        fi

        if [ "$fresh" = "1" ]; then
            read -r -p "  ${key} [${hint:-required}]: " ans || { ans=""; eof=1; }
        else
            read -r -p "  ${key} current: ${label} — [Enter=keep | new value]: " ans || { ans=""; eof=1; }
        fi
        local chosen="${ans:-$current}"
        if [ "$fresh" = "1" ] && [ -z "$ans" ]; then chosen="$default"; fi
        if [ -z "$chosen" ] && [ "$required" = "R" ]; then
            pwarn "$key is required — cannot be empty."
            if [ -n "$default" ] || [ "$generator" != "none" ]; then
                gen_out=$(generate_for "$key" "$generator")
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
    local decision=$1 group=$2 section=$3
    CURRENT_GROUP="$group"
    echo ""
    print_step "${decision} — ${group}  ($section)"
    if [[ "$group" == "Infra & Monitoring" ]] && [[ "$SIZING_SHOWN" -eq 0 ]]; then sizing_context; SIZING_SHOWN=1; fi
    ensure_config_toml "$section"
}

# WHY the list is loaded and not written here: config/config-spec.tsv is the one place a key is
# declared. This array is that file's rows, verbatim, so the prompt text, the validation type and
# the writer all come from one record instead of a copy that can drift.
VAR_SPECS=()
load_var_specs() {
    local row
    while IFS= read -r row; do
        [ -n "$row" ] && VAR_SPECS+=("$row")
    done < <(config_spec_rows)
}
load_var_specs

# The fresh walk asks one operator decision at a time (network, database, admin panel, contest,
# worker, tls-domain, security, schedules, tailscale, rpc) instead of walking six [toml] sections in
# file order: a first run is a series of questions a person answers, and the decision is the unit
# they think in. Rows keep their file order inside a decision.
order_specs_by_decision() {
    local d
    while IFS= read -r d; do
        printf '%s\n' "${VAR_SPECS[@]}" | awk -F'\037' -v d="$d" '$1 == d'
    done < <(config_spec_decisions)
}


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
        IFS=$'\037' read -r decision group section key type required default generator swap why reader writer <<<"$spec"
        if [[ "$group" != "$last_group" ]]; then
            echo ""
            print_step "$group  ($section)"
            last_group="$group"
            CURRENT_GROUP="$group"
        fi
        needs_fix "$section" "$key" "$type" "$required" || { record_stat "$group" kept; continue; }
        local newval
        newval=$(generate_for "$key" "$generator")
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
    WALK_SPECS=("${VAR_SPECS[@]}")
    if [ "$FRESH" -eq 1 ]; then
        mapfile -t WALK_SPECS < <(order_specs_by_decision)
    fi
    for spec in "${WALK_SPECS[@]}"; do
        IFS=$'\037' read -r decision group section key type required default generator swap why reader writer <<<"$spec"
        if [[ "$group|$decision" != "$LAST_GROUP" ]]; then
            walk_section "$decision" "$group" "$section"
            LAST_GROUP="$group|$decision"
        fi
        newval=$(ask_var "$section" "$key" "$type" "$required" "$default" "$generator" "$why" "$FRESH")
        cur_val=$(get_var "$section" "$key")
        if [ "$newval" = "$cur_val" ] && [ "$FRESH" -eq 0 ]; then
            record_stat "$group" kept
            continue
        fi
        apply_var "$section" "$key" "$newval" changed
    done
fi

print_summary
