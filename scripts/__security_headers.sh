#!/usr/bin/env bash
# scripts/__security_headers.sh — build the front door's response hardening.
#
# Sourced, never executed, immediately before the envsubst pipeline (like
# __domain_routes.sh). Every value is a variable an operator sets in config.toml;
# the defaults hold a working deployment, not a fixed policy, so compatibility is
# tuned by editing a list — never the template.

SERVER_TOKENS_OFF="${SERVER_TOKENS_OFF:-1}"
OCSP_STAPLING="${OCSP_STAPLING:-1}"

# Two levers, one header. HSTS_MAX_AGE is how long a browser keeps the HTTPS-only policy;
# HSTS_PRELOADED is whether the served name claims browser-list enrollment.
#
# WHY MAX_AGE is defaulted here: the template always substitutes the header, so a standalone
# source with no environment would otherwise render "max-age=" and ship an invalid directive.
HSTS_MAX_AGE="${HSTS_MAX_AGE:-31536000}"
HSTS_PRELOADED="${HSTS_PRELOADED:-0}"

# WHY the preload token is a lever and not a lookup: a deployment renders one header, and a
# header that asks the network is a header that can differ between two renders of the same
# commit. Enrollment is a fact the zone owner establishes once; the renderer's job is to state
# it, not to discover it. A claim with no list entry behind it is the same defect as a stapling
# directive that can never fire (WS-27), so the lever defaults to 0 — the header claims only
# what the server enforces — and 1 is set deliberately after the name is on the list.
case "${HSTS_PRELOADED}" in
  1) ;;
  *) HSTS_PRELOADED=0 ;;
esac

# The certificate the vhost will serve. Defaults to the path the template names, so the
# builder works when sourced on its own; __domain.sh exports the store it actually uses.
# CERT_DIR_NAME may be absolute (a relocated store), so it is not always joined to the repo.
_ocsp_default_cert_path() {
  local dir="${CERT_DIR_NAME:-letsencrypt}"
  [[ "$dir" == /* ]] || dir="${REPO_ROOT:-}/config/${dir}"
  printf '%s/live/%s/fullchain.pem' "$dir" "${CERT_LINEAGE_DOMAIN:-}"
}
OCSP_CERT_PATH="${OCSP_CERT_PATH:-$(_ocsp_default_cert_path)}"

# Whether the leaf names an OCSP responder.
#
# WHY this decides the directives rather than a fixed choice: nginx can only staple a
# response it can fetch, and it fetches from the URL in the certificate's AIA extension
# (src/event/ngx_event_openssl_stapling.c:463-469 logs "no OCSP responder URL in the
# certificate" and declines). Let's Encrypt removed that URL on 2025-05-07 and turned its
# responders off on 2025-08-06, publishing revocation through CRLs, so emitting stapling
# unconditionally ships a control that cannot fire — and a test asserting the directive
# text then reports protection that does not exist.
#
# A certificate that cannot be read is treated the same as one with no URL: stapling would
# gain nothing and guessing "on" is what produced the false assurance.
_ocsp_certificate_staplable() {
  local cert="$1" uri
  [[ -f "$cert" ]] || return 1
  command -v openssl >/dev/null 2>&1 || return 1
  uri="$(openssl x509 -in "$cert" -noout -ocsp_uri 2>/dev/null)" || return 1
  [[ -n "$uri" ]]
}

# The policy is enforced by default, and it always names a report target.
#
# WHY enforced and not report-only: a report-only policy blocks nothing, so a page that needs a
# source the policy omits keeps working — the deployment learns about it only if reports arrive,
# and F-103 measured the live vhosts sending report-only with no report target at all, which
# neither blocked nor collected. The tuning state is CSP_MODE=enforce+report-only: the policy is
# enforced and a copy of it is observed at the same time, so the switch is not a leap.
#
# WHY an unknown lever value stops the render instead of falling back: the two failure modes this
# closes are both silent — a typo that leaves the header off entirely (no protection, no report)
# and a typo that leaves only the report-only copy (the state above). A build that refuses names
# the value; a fallback would have served a policy nobody chose.
CSP_ENABLED="${CSP_ENABLED:-1}"
CSP_MODE="${CSP_MODE:-enforce}"
# WHY not empty: "report-uri" is what makes a violation visible, and a policy without one collects
# nothing. The default is the first-party path the template answers with a 204 sink; a deployment
# that runs its own collector sets an absolute https URL instead.
CSP_REPORT_URI="${CSP_REPORT_URI:-/csp-report}"
# The one path this edge itself serves as a report sink (config/grader.nginx.conf.template). A
# rooted target other than this one would be posted to and answered 404 by whichever route owns
# the path, so it is refused rather than rendered as protection that reports nothing.
CSP_REPORT_SINK_PATH="/csp-report"
# Each list uses `${VAR-default}`, not `${VAR:-default}`: an operator drops a directive
# by setting the list empty, and `:-` would treat that empty as unset and restore the
# default. An unset variable still gets the default.
CSP_DEFAULT_SRC="${CSP_DEFAULT_SRC-'self'}"
CSP_SCRIPT_SRC="${CSP_SCRIPT_SRC-'self'}"
CSP_STYLE_SRC="${CSP_STYLE_SRC-'self' 'unsafe-inline'}"
CSP_IMG_SRC="${CSP_IMG_SRC-'self' data:}"
CSP_FONT_SRC="${CSP_FONT_SRC-'self'}"
CSP_CONNECT_SRC="${CSP_CONNECT_SRC-'self'}"
CSP_OBJECT_SRC="${CSP_OBJECT_SRC-'none'}"
CSP_BASE_URI="${CSP_BASE_URI-'self'}"
CSP_FORM_ACTION="${CSP_FORM_ACTION-'self'}"
CSP_FRAME_ANCESTORS="${CSP_FRAME_ANCESTORS-'self'}"

_security_csp_policy() {
  local pair name value policy=""
  for pair in \
    "default-src:${CSP_DEFAULT_SRC}" \
    "script-src:${CSP_SCRIPT_SRC}" \
    "style-src:${CSP_STYLE_SRC}" \
    "img-src:${CSP_IMG_SRC}" \
    "font-src:${CSP_FONT_SRC}" \
    "connect-src:${CSP_CONNECT_SRC}" \
    "object-src:${CSP_OBJECT_SRC}" \
    "base-uri:${CSP_BASE_URI}" \
    "form-action:${CSP_FORM_ACTION}" \
    "frame-ancestors:${CSP_FRAME_ANCESTORS}"; do
    name="${pair%%:*}"
    value="${pair#*:}"
    [[ -n "$value" ]] || continue
    policy+="${policy:+; }${name} ${value}"
  done
  [[ -z "$CSP_REPORT_URI" ]] || policy+="${policy:+; }report-uri ${CSP_REPORT_URI}"
  printf '%s' "$policy"
}

# The header names CSP_MODE asks for, one per line, or a refusal. Two headers is the tuning
# state: enforcement stays on while the report copy collects what the policy would still block.
_csp_header_names() {
  case "${CSP_MODE}" in
    enforce) printf '%s\n' "Content-Security-Policy" ;;
    enforce+report-only) printf '%s\n%s\n' \
      "Content-Security-Policy" "Content-Security-Policy-Report-Only" ;;
    report-only) printf '%s\n' "Content-Security-Policy-Report-Only" ;;
    *) return 1 ;;
  esac
}

# Whether a report target is one a browser can post to and something can answer. A rooted path is
# accepted only when it is the sink this edge serves, because any other rooted path is posted to
# and answered 404 by whichever route owns it — the report would be lost silently. A collector the
# operator runs elsewhere is named as an absolute URL, which no path here can contradict.
_csp_report_target_valid() {
  local uri="$1"
  [[ "$uri" != *[[:space:]]* ]] || return 1
  [[ "$uri" == "${CSP_REPORT_SINK_PATH}" ]] && return 0
  [[ "$uri" =~ ^https?://[A-Za-z0-9.-]+(:[0-9]+)?/[^[:space:]]*$ ]] && return 0
  return 1
}

_security_headers_build() {
  local csp_name csp_names csp_policy=""
  if [[ "${SERVER_TOKENS_OFF}" == "1" ]]; then
    SERVER_TOKENS_DIRECTIVE="server_tokens off;"
  else
    SERVER_TOKENS_DIRECTIVE="# server_tokens left on (SERVER_TOKENS_OFF=0)"
  fi

  # ssl_stapling reuses the http-level resolver the route targets already declare,
  # so no second resolver line (and no duplicate-directive conflict) is emitted.
  #
  # The directives are emitted only when the certificate can actually be stapled, so the
  # rendered file never claims a control this CA cannot satisfy. The note is what an
  # operator sees instead, and is empty when nothing needed saying.
  OCSP_STAPLING_NOTE=""
  if [[ "${OCSP_STAPLING}" != "1" ]]; then
    OCSP_STAPLING_DIRECTIVES="# OCSP stapling disabled (OCSP_STAPLING=0)"
  elif _ocsp_certificate_staplable "${OCSP_CERT_PATH}"; then
    OCSP_STAPLING_DIRECTIVES="ssl_stapling on;
ssl_stapling_verify on;"
    OCSP_STAPLING_ANCHOR="ssl_trusted_certificate /etc/letsencrypt/live/${CERT_LINEAGE_DOMAIN}/fullchain.pem;"
  else
    OCSP_STAPLING_DIRECTIVES="# OCSP stapling off: the certificate names no OCSP responder (OCSP_STAPLING=1)"
    if [[ -f "${OCSP_CERT_PATH}" ]]; then
      OCSP_STAPLING_NOTE="OCSP stapling off: ${CERT_LINEAGE_DOMAIN} carries no OCSP responder URL, so nginx has nothing to staple; revocation for this certificate is published through Certificate Revocation List distribution points"
    else
      OCSP_STAPLING_NOTE="OCSP stapling off: ${OCSP_CERT_PATH} cannot be read, so stapling is not claimed; revocation is not checked from this file"
    fi
  fi
  # The anchor is a directive of its own, not part of stapling: it belongs with the chain
  # regardless, and an empty value is dropped from the template rather than left blank.
  [[ -n "${OCSP_STAPLING_ANCHOR:-}" ]] || OCSP_STAPLING_ANCHOR="# OCSP trust anchor not emitted (stapling is off)"

  # The CSP decision is validated before any value is produced, so a refused render leaves no
  # half-built header behind for a caller that ignores the status.
  case "${CSP_ENABLED}" in
    0) CSP_HEADER="# Content-Security-Policy disabled (CSP_ENABLED=0)" ;;
    1)
      csp_names="$(_csp_header_names)" \
        || log_die "CSP_MODE='${CSP_MODE}' is not one of enforce, enforce+report-only, report-only — refusing to render a policy delivery nobody chose" 1
      _csp_report_target_valid "${CSP_REPORT_URI}" \
        || log_die "CSP_REPORT_URI='${CSP_REPORT_URI}' must be ${CSP_REPORT_SINK_PATH} (the sink this edge serves) or an absolute http(s) collector URL — a policy whose reports go nowhere is the defect F-103 measured" 1
      csp_policy="$(_security_csp_policy)"
      CSP_HEADER=""
      while IFS= read -r csp_name; do
        [[ -n "${csp_name}" ]] || continue
        [[ -z "${CSP_HEADER}" ]] || CSP_HEADER+=$'\n'
        CSP_HEADER+="add_header ${csp_name} \"${csp_policy}\" always;"
      done <<<"${csp_names}"
      ;;
    *) log_die "CSP_ENABLED='${CSP_ENABLED}' must be 0 or 1 — neither 'on but unenforced' nor 'off silently' is a decision this renderer will take for the operator" 1 ;;
  esac

  # The token follows the lever, so the header never promises a browser-side behaviour that the
  # operator has not declared.
  local hsts_preload=""
  [[ "${HSTS_PRELOADED}" == "1" ]] && hsts_preload="; preload"
  HSTS_HEADER="add_header Strict-Transport-Security \"max-age=${HSTS_MAX_AGE}; includeSubDomains${hsts_preload}\" always;"
  # A location that declares any add_header drops every server-level one, so the
  # static-asset location re-declares HSTS and CSP alongside its Cache-Control.
  LOCATION_SECURITY_HEADERS="${HSTS_HEADER}
${CSP_HEADER}"

export SERVER_TOKENS_DIRECTIVE OCSP_STAPLING_DIRECTIVES OCSP_STAPLING_ANCHOR OCSP_STAPLING_NOTE CSP_HEADER HSTS_HEADER HSTS_PRELOADED LOCATION_SECURITY_HEADERS PROXY_IDENTITY_DIRECTIVES
}
# The four headers that identify the client to an origin, defined once.
#
# WHY they cannot live only at server level: nginx inherits `proxy_set_header` from the
# enclosing block ONLY when the location declares none of its own, and the rule is per
# directive, not per header. A location that adds the two websocket headers therefore
# drops Host, X-Real-IP, X-Forwarded-For and X-Forwarded-Proto outright — the origin then
# sees nginx's default Host and no client address, which collapses every per-address
# limit and every audit row into one bucket (WS-100).
#
# WHY one string instead of four lines per location: the four values must stay identical
# wherever they are re-declared, and a copy in each block drifts the moment one is edited.
# Read as a heredoc with a quoted delimiter so the `$` values reach nginx as variables.
read -r -d '' PROXY_IDENTITY_DIRECTIVES <<'IDENTITY' || true
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
IDENTITY

# Locations in a RENDERED config that set a proxy header of their own but do not send the
# client identity. Reported from the artifact rather than the template on purpose: the template
# carries the placeholder, so a scan of it proves only that a line is written — a rendered file
# that predates the template change still serves the dropped headers, and this is the only place
# that difference is visible.
_proxy_identity_violations() {
  local file="$1"
  [[ -r "$file" ]] || return 1
  awk '
    /location[[:space:]]/ && /{/ { inloc=1; depth=0; body=""; name=$0 }
    inloc {
      for (i=1;i<=length($0);i++) { c=substr($0,i,1); if (c=="{") depth++; else if (c=="}") depth-- }
      body = body "\n" $0
      if (depth==0) {
        if (body ~ /proxy_set_header/ && body !~ /X-Forwarded-Proto/) {
          gsub(/^[ \t]+/, "", name); gsub(/[ \t]+/, " ", name)
          print name
        }
        inloc=0
      }
    }
  ' "$file"
}

# Status row for the identity headers. A violation is a warning, not a failure: the deployment
# still serves traffic, but every per-address limit and audit row behind that location collapse.
_log_proxy_identity() {
  local file="${1:-}" out count
  if [[ -z "$file" || ! -r "$file" ]]; then
    printf '  %-30s' "Proxy identity:"; printf 'UNKNOWN (no rendered config to inspect)\n'
    return 0
  fi
  out="$(_proxy_identity_violations "$file")" || true
  if [[ -z "$out" ]]; then
    printf '  %-30s' "Proxy identity:"; printf 'PASS (every header-setting location sends the client identity)\n'
  else
    count="$(printf '%s\n' "$out" | wc -l | tr -d ' ')"
    printf '  %-30s' "Proxy identity:"
    printf 'WARN (%s location(s) drop it: %s)\n' "$count" "$(printf '%s' "$out" | tr '\n' ' ')"
  fi
}

# The header the current levers produce, without the nginx directive wrapper. Exists so status
# can report the rendered policy instead of re-deriving it from the config and disagreeing with
# the file. Lives here, beside the builder, because it is a property of the header itself.
_hsts_header_preview() {
  local header
  # A subshell runs the builder and reports the variable, so the caller's environment is
  # untouched and no temporary file is needed.
  header="$(
    _security_headers_build >/dev/null 2>&1 || true
    printf '%s' "${HSTS_HEADER:-}"
  )" || return 1
  [[ -n "$header" ]] || return 1
  # The value is everything between the first and last double quote; parameter expansion
  # avoids a sed expression whose backslashes can be mangled by any edit in transit.
  header="${header#*\"}"
  printf '%s' "${header%\"*}"
}

# Reports the HSTS policy the renderer actually produces, not the value in the config file.
#
# WHY the builder is driven rather than the variables read: the header is assembled from several
# levers, and a status line that re-derives the string would agree with itself even when the
# rendered file disagrees. This calls the same function the render calls, so the row is a
# detection signal for drift between intent and output.
_log_hsts_policy() {
  local header preload age
  header="$(_hsts_header_preview)"
  if [[ -z "$header" ]]; then
    printf '  %-30s' "HSTS:"; printf 'UNKNOWN (the header could not be rendered)\n'
    return 0
  fi
  age="${header##*max-age=}"; age="${age%%;*}"
  preload="no"; [[ "$header" == *"; preload"* ]] && preload="yes"
  printf '  %-30s' "HSTS:"
  if [[ "$age" =~ ^[0-9]+$ ]] && (( age >= 31536000 )) && [[ "$preload" == "no" ]]; then
    printf 'PASS (max-age=%s, includeSubDomains, no preload claim)\n' "$age"
  elif [[ "$age" =~ ^[0-9]+$ ]] && (( age >= 31536000 )); then
    printf 'PASS (max-age=%s, includeSubDomains, preload claimed — the name must be on the list)\n' "$age"
  else
    printf 'WARN (max-age=%s is below one year or unreadable)\n' "${age:-empty}"
  fi
}

