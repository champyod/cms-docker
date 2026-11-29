#!/usr/bin/env bash
# scripts/__secrets-rotate.sh — Secrets audit, generation, and rotation.
#
# Scans .env files for weak/default secrets, generates new credentials,
# and applies them with stack restarts. Never rotates without explicit --apply.
#
# Alternative: HashiCorp Vault (optional, VAULT_ENABLED=0) — see config.toml.example [infra] VAULT_*
#   Vault provides auto-rotation + audit via hashicorp/vault:1.15 (--profile vault)
#   This script works without Vault; Vault is opt-in, disabled by default, local overrides gitignored via config.toml
#
# Usage:
#   __secrets-rotate.sh --audit              list weak secrets (read-only)
#   __secrets-rotate.sh --generate --out .env.new   create new credentials
#   __secrets-rotate.sh --apply              overwrite .env files + restart stacks
#   Vault alternative: VAULT_ENABLED=1 docker compose -f docker-compose.vault.yml --profile vault up -d

set -eu
# pipefail only if available
if (set -o pipefail 2>/dev/null); then
    set -o pipefail
fi
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "$REPO_ROOT"

# shellcheck source=/dev/null
source "${SCRIPT_DIR}/__lib/common.sh"
# shellcheck disable=SC1091
[ -f "${SCRIPT_DIR}/__lib/worker_secrets.sh" ] && source "${SCRIPT_DIR}/__lib/worker_secrets.sh"

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
env_val() {
  local file="$1" key="$2" raw
  raw="$(awk -F= -v k="$key" '$1==k {v=$0; sub(/^[^=]*=/,"",v); gsub(/^[ \t]+|[ \t\r]+$/,"",v); print v; exit}' "$file" 2>/dev/null || true)"
  env_unquote "$raw"
}

is_weak_secret() {
  local value="$1"
  [[ -z "$value" ]] && return 0
  case "$value" in
    cmspassword|usern4me|passw0rd|8e045a51e4b102ea803c06f92841a1fb|DEFAULT_SECRET_KEY) return 0 ;;
  esac
  [[ "$value" == CHANGE_ME* ]] && return 0
  [[ "$value" == YOUR_* ]] && return 0
  [[ "$value" == *PASSWORD_HERE* ]] && return 0
  [[ "$value" == *GENERATE_WITH* ]] && return 0
  return 1
}

is_default_htpasswd() {
  local file="$1"
  [[ ! -f "$file" ]] && return 0
  local content
  content="$(cat "$file" 2>/dev/null)"
  [[ -z "$content" ]] && return 0
  [[ "$content" == *"admin:admin"* ]] && return 0
  return 1
}

# ---------------------------------------------------------------------------
# Load environment
# ---------------------------------------------------------------------------
if [[ -f "${REPO_ROOT}/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${REPO_ROOT}/.env" 2>/dev/null || true
  set +a
fi

# ---------------------------------------------------------------------------
# Usage
# ---------------------------------------------------------------------------
usage() {
  cat <<'EOF'
Usage: __secrets-rotate.sh <mode> [options]

Modes:
  --audit                 List weak/default secrets in .env files (read-only)
  --generate --out FILE   Generate new secrets and write to FILE
  --apply                 Overwrite .env files and restart Docker stacks

Options:
  --out <file>            Output file for --generate (default: .env.new)
  --push user@host:/path  Push shared secrets to a worker box (repeatable,
                          applied pre-restart so remotes cut over together)
  --help                  Show this help

Audited secrets:
  - POSTGRES_PASSWORD (.env) — both file + inline
  - CMS_SECRET_KEY (.env / cms.toml)
  - AUTH_SECRET (.env)
  - SECRET_KEY (admin-panel/.env)
  - AUTH_SECRET (admin-panel/.env)
  - funnel.htpasswd (config/funnel.htpasswd)
  - htpasswd_rws (config/htpasswd_rws)
  - the ranking pair (config/cms.ranking.toml, and the sample that must ship none)

Warning: --apply checks remote worker reference (WORKER / CORE_SERVICES_HOST)
and warns if rotation would break RPC to the worker node.
EOF
}

# ---------------------------------------------------------------------------
# Audit subcommand
# ---------------------------------------------------------------------------
cmd_audit() {
  log_info "Secrets audit — scanning .env files and config"
  echo ""
  local weak=0 total=0

  # POSTGRES_PASSWORD in .env
  _audit_env_key ".env" "POSTGRES_PASSWORD" && weak=$((weak + 1))
  total=$((total + 1))

  # AUTH_SECRET in .env
  _audit_env_key ".env" "AUTH_SECRET" && weak=$((weak + 1))
  total=$((total + 1))

  # AUTH_SECRET in admin-panel/.env
  if [[ -f "admin-panel/.env" ]]; then
    _audit_env_file_key "admin-panel/.env" "AUTH_SECRET" && weak=$((weak + 1))
    total=$((total + 1))
  fi

  # SECRET_KEY in admin-panel/.env
  if [[ -f "admin-panel/.env" ]]; then
    _audit_env_file_key "admin-panel/.env" "SECRET_KEY" && weak=$((weak + 1))
    total=$((total + 1))
  fi

  # CMS_SECRET_KEY in cms.toml
  if [[ -f "config/cms.toml" ]]; then
    local val
    val="$(grep -oP 'CMS_SECRET_KEY\s*=\s*\K.*' config/cms.toml 2>/dev/null || true)"
    if is_weak_secret "$val"; then
      log_warn "WEAK: CMS_SECRET_KEY in config/cms.toml is default/empty"
      weak=$((weak + 1))
    else
      log_info "OK:   CMS_SECRET_KEY in config/cms.toml"
    fi
    total=$((total + 1))
  fi

  # funnel.htpasswd
  if is_default_htpasswd "config/funnel.htpasswd"; then
    log_warn "WEAK: config/funnel.htpasswd has default or missing credentials"
    weak=$((weak + 1))
  else
    log_info "OK:   config/funnel.htpasswd"
  fi
  total=$((total + 1))

  # The ranking pair. WHY it is checked through the renderer: that script owns what a usable
  # ranking credential is, and a second copy of the rule here would disagree with the one that
  # refuses to render (`scripts/__ranking_credentials.sh check`).
  if [[ -x scripts/__ranking_credentials.sh || -f scripts/__ranking_credentials.sh ]]; then
    local ranking_rc=0
    bash scripts/__ranking_credentials.sh check config/cms.ranking.toml >/dev/null 2>&1 || ranking_rc=$?
    case "$ranking_rc" in
      0) log_info "OK:   ranking credential in config/cms.ranking.toml" ;;
      1) log_warn "WEAK: ranking credential in config/cms.ranking.toml is empty or a placeholder"; weak=$((weak + 1)) ;;
      2) log_info "OK:   no config/cms.ranking.toml — no classic ranking credential is deployed" ;;
      *) log_warn "UNKNOWN: the ranking credential could not be checked"; weak=$((weak + 1)) ;;
    esac
    total=$((total + 1))
    if bash scripts/__ranking_credentials.sh check --template config/cms.ranking.sample.toml >/dev/null 2>&1; then
      log_info "OK:   config/cms.ranking.sample.toml ships no credential"
    else
      # A template that ships a credential hands it to every clone: F-102/F-309.
      log_warn "WEAK: config/cms.ranking.sample.toml ships a password — the template must carry none"
      weak=$((weak + 1))
    fi
    total=$((total + 1))
  else
    log_warn "MISSING: scripts/__ranking_credentials.sh — the ranking pair cannot be checked"
    weak=$((weak + 1))
    total=$((total + 1))
  fi

  # htpasswd_rws
  if is_default_htpasswd "config/htpasswd_rws"; then
    log_warn "WEAK: config/htpasswd_rws has default or missing credentials"
    weak=$((weak + 1))
  else
    log_info "OK:   config/htpasswd_rws"
  fi
  total=$((total + 1))

  echo ""
  log_info "Audit complete: $weak weak out of $total checked"

  # Remote worker RPC warning
  _check_remote_worker_ref

  if (( weak > 0 )); then
    log_warn "Run --generate --out .env.new to create new secrets, then --apply to deploy"
  fi
}

_audit_env_key() {
  local file="$1" key="$2"
  local val
  val="$(env_val "$file" "$key" 2>/dev/null)"
  if is_weak_secret "$val"; then
    log_warn "WEAK: $key in $file — default/placeholder value"
    return 0
  elif [[ -n "$val" ]]; then
    log_info "OK:   $key in $file"
    return 1
  else
    log_warn "MISSING: $key in $file"
    return 0
  fi
}

_audit_env_file_key() {
  local file="$1" key="$2"
  local val raw
  raw="$(awk -F= -v k="$2" '$1==k {v=$0; sub(/^[^=]*=/,"",v); gsub(/^[ \t]+|[ \t\r]+$/,"",v); print v; exit}' "$file" 2>/dev/null || true)"
  val="$(env_unquote "$raw")"
  if is_weak_secret "$val"; then
    log_warn "WEAK: $key in $file — default/placeholder value"
    return 0
  elif [[ -n "$val" ]]; then
    log_info "OK:   $key in $file"
    return 1
  else
    log_warn "MISSING: $key in $file"
    return 0
  fi
}

# ---------------------------------------------------------------------------
# Remote worker reference check
# ---------------------------------------------------------------------------
_check_remote_worker_ref() {
  echo ""
  log_info "Remote worker RPC check"
  # Registry-derived: any fleet host that is not this box must be pushed.
  local remote_hosts host
  remote_hosts="$(awk -F= '/^WORKER_[0-9]+=/{v=$0; sub(/^[^=]*=/,"",v); print v}' .env 2>/dev/null | cut -d: -f1 | sort -u || true)"
  local remote_refs=0
  for host in $remote_hosts; do
    case "$host" in
      0.0.0.0|127.*|localhost|"") continue ;;
    esac
    log_warn "  fleet references remote $host — push new secrets or RPC breaks"
    remote_refs=1
  done

  if [[ "$remote_refs" -eq 0 ]]; then
    log_info "  No remote worker references found — rotation is safe"
  else
    log_warn "  After rotation, push to each remote: --push user@host:/remote/repo/path (repeatable)"
  fi
}

# ---------------------------------------------------------------------------
# Generate subcommand
# ---------------------------------------------------------------------------
cmd_generate() {
  local outfile="${GENERATE_OUT:-.env.new}"

  log_info "Generating new secrets to $outfile"

  # Generate secrets
  local postgres_password cms_secret auth_secret secret_key
  postgres_password="$(openssl rand -base64 24 | tr -dc 'a-zA-Z0-9' | head -c 32)"
  cms_secret="$(openssl rand -hex 32)"
  auth_secret="$(openssl rand -hex 32)"
  secret_key="$(openssl rand -hex 32)"

  # Generate htpasswd
  local htpasswd_hash=""
  local funnel_user="${FUNNEL_USER:-admin}"
  # The ranking pair is never written into a tracked file: it goes into this generated file, and
  # --apply renders it into the untracked deploy artifact.
  local ranking_generated
  ranking_generated="$(bash scripts/__ranking_credentials.sh generate 2>/dev/null)" \
    || log_die "could not generate a ranking credential — scripts/__ranking_credentials.sh failed" 1
  local funnel_pass
  funnel_pass="$(openssl rand -base64 12 | tr -dc 'a-zA-Z0-9' | head -c 16)"

  if command -v openssl >/dev/null 2>&1; then
    htpasswd_hash="$(openssl passwd -apr1 "$funnel_pass" 2>/dev/null || true)"
  fi

  # Write output
  cat > "$outfile" <<SECRETS
# Generated secrets — $(date -u +%Y-%m-%dT%H:%M:%SZ)
# Review these values, then run: ./cms secrets rotate

# Database password (.env)
POSTGRES_PASSWORD=${postgres_password}

# CMS secret key (config/cms.toml)
CMS_SECRET_KEY=${cms_secret}

# Next.js admin panel secrets (.env + admin-panel/.env)
AUTH_SECRET=${auth_secret}
SECRET_KEY=${secret_key}

# Funnel htpasswd credentials
FUNNEL_USER=${funnel_user}
FUNNEL_PASS=${funnel_pass}
${ranking_generated}
SECRETS

  # Generate htpasswd file if possible
  if [[ -n "$htpasswd_hash" ]]; then
    echo "${funnel_user}:${htpasswd_hash}" > "${outfile}.htpasswd"
    log_info "htpasswd written to ${outfile}.htpasswd"
  else
    log_warn "openssl passwd unavailable — cannot generate htpasswd"
  fi

  chmod 600 "$outfile"
  [[ -f "${outfile}.htpasswd" ]] && chmod 600 "${outfile}.htpasswd"

  log_info "New secrets generated in $outfile"
  log_info "Review the file, then apply with: --apply"
}

# ---------------------------------------------------------------------------
# Apply subcommand
# ---------------------------------------------------------------------------
cmd_apply() {
  local secrets_file="${GENERATE_OUT:-.env.new}"
  _ensure_secrets_file "$secrets_file"

  log_info "Applying secret rotation"
  echo ""

  # Require confirmation
  if [[ -t 0 ]]; then
    read -r -p "This will overwrite secrets in .env files and restart stacks. Continue? [y/N] " confirm
    if [[ ! "$confirm" =~ ^[Yy] ]]; then
      log_info "Aborted"
      return 0
    fi
  fi

  # Source generated secrets
  # shellcheck disable=SC1091
  source "$secrets_file" 2>/dev/null || true

  # Update config.toml with new secrets, then re-run sync
  local toml_updated=0
  if [[ -n "${POSTGRES_PASSWORD:-}" ]]; then
    _update_config_toml "POSTGRES_PASSWORD" "$POSTGRES_PASSWORD" && toml_updated=1
  fi
  if [[ -n "${AUTH_SECRET:-}" ]]; then
    _update_config_toml "AUTH_SECRET" "$AUTH_SECRET" && toml_updated=1
  fi
  if [[ -n "${CMS_SECRET_KEY:-}" ]]; then
    _update_config_toml "CMS_SECRET_KEY" "$CMS_SECRET_KEY" && toml_updated=1
  fi

  # Update admin-panel/.env — AUTH_SECRET, SECRET_KEY (separate consumer)
  if [[ -f "admin-panel/.env" ]]; then
    [[ -n "${AUTH_SECRET:-}" ]] && _update_env_file_key "admin-panel/.env" "AUTH_SECRET" "$AUTH_SECRET"
    [[ -n "${SECRET_KEY:-}" ]] && _update_env_file_key "admin-panel/.env" "SECRET_KEY" "$SECRET_KEY"
  fi

  # The ranking credential is rendered, never tracked: the file the ranking server reads is a
  # deploy artifact from __ranking_credentials.sh, so a rotation has to rewrite it here.
  if [[ -n "${CMS_RANKING_USERNAME:-}" && -n "${CMS_RANKING_PASSWORD:-}" ]]; then
    CMS_RANKING_USERNAME="$CMS_RANKING_USERNAME" CMS_RANKING_PASSWORD="$CMS_RANKING_PASSWORD" \
      bash scripts/__ranking_credentials.sh render \
      || log_warn "ranking credential render failed — the classic ranking keeps its previous pair"
  else
    log_warn "CMS_RANKING_USERNAME/CMS_RANKING_PASSWORD absent from ${secrets_file} — the ranking credential was not rotated"
  fi

  # Update htpasswd
  if [[ -f "${secrets_file}.htpasswd" ]]; then
    cp -f "${secrets_file}.htpasswd" config/funnel.htpasswd
    chmod 600 config/funnel.htpasswd
    log_info "Updated config/funnel.htpasswd"
  fi

  # Regenerate .env from config.toml
  if [[ "$toml_updated" -eq 1 ]] && [[ -f "scripts/__config_sync.sh" ]]; then
    log_info "Regenerating .env via config sync"
    bash scripts/__config_sync.sh || log_warn "config sync failed — manual intervention may be needed"
  fi

  # Grace ordering: remotes carry the new secrets before local stacks
  # restart. Single-valid secrets (DB passwords) still have a cutover
  # window — this narrows it to one command instead of manual copy.
  if [[ "${#PUSH_TARGETS[@]}" -gt 0 ]] && declare -F push_worker_secrets >/dev/null; then
    local target
    for target in "${PUSH_TARGETS[@]}"; do
      push_worker_secrets "$target" "" || log_warn "push to $target failed — update it manually before restarting"
    done
  fi

  # Restart core stack (database needs new password)
  log_info "Restarting core stack..."
  make core 2>/dev/null || log_warn "core stack restart failed"

  # Restart admin stack (AUTH_SECRET change needs restart)
  log_info "Restarting admin stack..."
  make admin 2>/dev/null || log_warn "admin stack restart failed"

  # Restart contest stack
  log_info "Restarting contest stack..."
  make contest 2>/dev/null || log_warn "contest stack restart failed"

  # Restart funnel/proxy
  log_info "Restarting contest proxy..."
  make contest 2>/dev/null || true

  echo ""
  _check_remote_worker_ref

  log_info "Secret rotation applied — verify services are healthy with: ./cms status"
}

# WHY: a missing secrets file makes the apply prompt unanswerable — the operator
# confirms an overwrite of values that do not exist yet — so the file is checked
# first and generated in place when a terminal is there to ask on.
_ensure_secrets_file() {
  local secrets_file="$1"
  [[ -f "$secrets_file" ]] && return 0

  local answer
  if [[ -t 0 ]]; then
    read -r -p "No generated secrets found. Generate now? [y/N] " answer || answer=""
    if [[ "$answer" =~ ^[Yy] ]]; then
      cmd_generate || true
      [[ -f "$secrets_file" ]] && return 0
      log_warn "generation produced no $secrets_file"
    fi
  fi

  log_die "secrets file not found: $secrets_file — run --generate first" 1
}

_update_config_toml() {
  local key="$1" value="$2" toml="${REPO_ROOT}/config.toml"
  if [[ ! -f "$toml" ]]; then
    log_warn "config.toml not found — cannot update $key"
    return 1
  fi
  # Update existing key across all sections (sed matches key = anywhere)
  if grep -q "^${key}\s*=" "$toml"; then
    sed -i "s|^${key}\s*=.*|${key} = \"${value}\"|" "$toml"
    log_info "Updated $key in config.toml"
    return 0
  else
    log_warn "$key not found in config.toml — cannot update"
    return 1
  fi
}

_update_env_file_key() {
  local file="$1" key="$2" value="$3"
  if grep -q "^${key}=" "$file"; then
    sed -i "s|^${key}=.*|${key}=${value}|" "$file"
    log_info "Updated $key in $file"
  else
    echo "${key}=${value}" >> "$file"
    log_info "Added $key to $file"
  fi
}

# ---------------------------------------------------------------------------
# Argument parsing
# ---------------------------------------------------------------------------
MODE=""
GENERATE_OUT=".env.new"
PUSH_TARGETS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --audit)    MODE="audit"; shift ;;
    --generate) MODE="generate"; shift ;;
    --apply)    MODE="apply"; shift ;;
    --out)      GENERATE_OUT="$2"; shift 2 ;;
    --push)     PUSH_TARGETS+=("$2"); shift 2 ;;
    --push=*)   PUSH_TARGETS+=("${1#--push=}"); shift ;;
    --help|-h)  usage; exit 0 ;;
    *)          log_die "unknown option: $1 — see --help" 1 ;;
  esac
done

case "$MODE" in
  audit)    cmd_audit ;;
  generate) cmd_generate ;;
  apply)    cmd_apply ;;
  "")       usage; exit 1 ;;
  *)        log_die "unknown mode: $MODE" 1 ;;
esac
