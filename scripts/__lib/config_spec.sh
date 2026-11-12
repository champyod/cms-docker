#!/usr/bin/env bash
# The ONE loader for config/config-spec.tsv.
#
# WHY a lib and not a second copy of the key list in each script: the wizard prompts, the parity
# gate and the config.toml.example renderer all have to agree about which keys exist, what type
# each one is and why it exists. Reading one file through one function is what makes that
# agreement structural instead of remembered.
#
# Every row is a tab-separated record; see the header of config/config-spec.tsv for the columns.
# Callers read a row with:
#   IFS=$'\t' read -r decision group section key type required default generator swap why reader writer <<<"$row"
# `why` is prose and may contain spaces, commas and dashes — never a tab.

CONFIG_SPEC_FILE="${CONFIG_SPEC_FILE:-${REPO_ROOT:-$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)}/config/config-spec.tsv}"

# Key rows in file order: comment lines and the column header are not rows.
#
# WHY the fields leave here separated by US (0x1f) and not by the tab the file uses: a tab is IFS
# whitespace, so bash's `read` collapses runs of it and an empty column (required, default, why)
# disappears — the row would silently shift one field left. US is not whitespace, so every column
# survives, empty or not.
config_spec_rows() {
    awk -F'\t' 'NF == 12 && $1 !~ /^#/ && $1 != "decision"' "$CONFIG_SPEC_FILE" | tr '\t' '\037'
}

# The decisions in the order the fresh-setup walk offers them. The order is stated here, once,
# because it is the sequence a first run asks its questions in — not whatever order the file
# happens to list keys in. A decision with no keys is dropped.
CONFIG_SPEC_DECISION_ORDER="network database admin-panel contest worker tls-domain security schedules tailscale rpc"

config_spec_decisions() {
    local d present
    present=$(config_spec_rows | awk -F'\037' '{ print $1 }' | LC_ALL=C sort -u)
    for d in $CONFIG_SPEC_DECISION_ORDER; do
        printf '%s\n' "$present" | grep -qx "$d" && printf '%s\n' "$d"
    done
}

config_spec_count() {
    config_spec_rows | wc -l | tr -d ' '
}

# A row looked up by section and key; empty output when the key is not in the spec.
config_spec_row() {
    awk -F'\t' -v s="$1" -v k="$2" 'NF == 12 && $3 == s && $4 == k { print; exit }' "$CONFIG_SPEC_FILE"
}

# The validation type of a key ("str" when the key is unknown).
config_spec_type() {
    local row
    row=$(config_spec_row "$1" "$2")
    [ -n "$row" ] || { echo "str"; return 0; }
    printf '%s\n' "$row" | cut -f5
}

# What a change to this key costs: hot | recreate | render. Unknown keys read as recreate, the
# conservative class — an unknown key has no reader that could pick up a hot write.
config_spec_swap() {
    local row
    row=$(config_spec_row "$1" "$2")
    [ -n "$row" ] || { echo "recreate"; return 0; }
    printf '%s\n' "$row" | cut -f9
}

# Whether a TOML file declares a key at all, as opposed to setting it to the empty string.
# A `[section]` line only counts when it is exactly the header, so a key named like a section
# cannot satisfy a lookup, and the scan stops at the next header like a TOML parser would.
#
# WHY this is here and not inline at each caller: the seed has to tell "absent" from "empty"
# (an empty string is a real setting) and so does the validation pass in front of it — two
# inline copies of this scan are two chances to disagree about which keys the file declares.
config_toml_declares() {
    local file="$1" section="$2" key="$3"
    [ -f "$file" ] || return 1
    awk -v sec="[$section]" -v k="$key" '
        { line = $0; sub(/[ \t\r]+$/, "", line) }
        line == sec { inside = 1; next }
        /^[ \t]*\[/ { inside = 0 }
        inside { t = line; sub(/^[ \t]+/, "", t); if (t ~ ("^" k "[ \t]*=")) { found = 1; exit } }
        END { exit !found }
      ' "$file"
}

# Validate a value against its spec type. ONE implementation: the setup walk checks a typed value
# before it writes config.toml, and the seed checks the same value before it becomes the row the
# runtime reads — so a value the walk accepted cannot fail at the row, and a hand-edited file cannot
# smuggle one past the prompt.
#
# WHY a port is bounded to 1..65535 rather than "a positive number": 70000 is numeric and no
# service can bind it, and the seed is the last place a bad number can be refused.
config_spec_validate() {
    local type="$1" value="$2"
    case "$type" in
        port)
            case "$value" in ''|*[!0-9]*) return 1 ;; esac
            [ "$value" -ge 1 ] && [ "$value" -le 65535 ]
            ;;
        num)
            case "$value" in ''|*[!0-9]*) return 1 ;; *) return 0 ;; esac
            ;;
        bool)
            [ "$value" = "true" ] || [ "$value" = "false" ]
            ;;
        url)
            [ -z "$value" ] || [ "${value#http://}" != "$value" ] || [ "${value#https://}" != "$value" ]
            ;;
        enum:*)
            local opts="${type#enum:}"
            case ",$opts," in *",$value,"*) return 0 ;; *) return 1 ;; esac
            ;;
        *)
            return 0
            ;;
    esac
}

# Every spec type a value can declare. The renderer and the panel's validator both switch on this
# vocabulary, so a new type prefix has to be added here first — the parity gate refuses a spec row
# whose type is not in this list.
CONFIG_SPEC_TYPES="str secret port num bool url enum"
