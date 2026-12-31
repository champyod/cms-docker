# Default Edge Proxy — Caddy + CrowdSec + AppSec

The default edge is `docker-compose.edge.yml`: a custom Caddy 2.11.7 build, CrowdSec
LAPI with the crowdsec bouncer, and CrowdSec AppSec (inline WAF) enabled by default.
Existing CMS core services, database, workers, and the `make core/admin/contest/worker`
workflows are unchanged.

```bash
./cms config sync     # generates secrets, .env and config.toml keys
make edge             # renders routes and starts Caddy + CrowdSec on host 80/443
make edge-stop        # stop the edge containers
make edge-clean       # remove the edge containers and volumes
make edge-render      # render config/proxy/generated/*.caddy without starting anything
```

`make edge` needs the existing CMS stacks running (or at least their `cms-network`) and
reads certificates from `config/letsencrypt/live/<lineage>/`, the same store certbot
writes. `edge-cert-bootstrap` writes a stand-in certificate for a fresh checkout.

## What the edge enforces

| Control | How |
|---|---|
| TLS | TLS 1.3 only (`protocols tls1.3`); certificate files read from the shared store |
| Headers | HSTS (`HSTS_MAX_AGE`, `HSTS_PRELOADED`), nosniff, `X-Frame-Options`, Referrer-Policy, Permissions-Policy, `-Server`, `-X-Powered-By` |
| Streaming | `flush_interval -1` on every upstream; WebSocket upgrades pass through without buffering |
| Client identity | `Host`, `X-Real-IP`, `X-Forwarded-Proto`, and `X-CMS-Trusted-Proxy` (`FORWARDED_TRUST_MARKER`) stamped on every proxied CMS upstream; origins stay fail-closed when the marker is unset |
| CrowdSec | LAPI bouncer, streaming decisions, `enable_hard_fails` (Caddy refuses to start without LAPI) |
| AppSec | Inline AppSec on every route by default; body-inspection exemptions are scoped only to upload routes (contest submissions, panel testcases/statements/attachments, classic-admin testcase/statement/attachment uploads) |
| Uploads | Exempt routes keep the CrowdSec IP bouncer, `request_body max_size` from `PROXY_MAX_BODY_SIZE`, and a per-IP `rate_limit` zone |
| Rate limits | Per-IP sliding-window zones for login, ranking auth and uploads |

The custom image is built by `docker/caddy/Dockerfile`: digest-pinned Caddy
`2.11.7-builder-alpine` and `2.11.7-alpine`, `xcaddy` with pinned
`caddy-crowdsec-bouncer` (HTTP + AppSec) and `caddy-ratelimit` modules, module IDs
verified with `caddy list-modules` at build time, file capabilities stripped with
`setcap -r`, and runtime user/group `10001:10001`. Compose also drops all capabilities,
sets `no-new-privileges`, and uses a read-only root filesystem.

## Trusted upstream proxies

By default the edge is a direct public edge: `X-Forwarded-For` is overwritten with
`{remote_host}` and no RFC 1918 range is trusted blindly.

If the server sits behind an organizational or LAN reverse proxy, list that proxy's
addresses in `UPSTREAM_TRUSTED_PROXIES` (`config.toml`, `[infra]`):

```toml
UPSTREAM_TRUSTED_PROXIES = "198.51.100.0/24,203.0.113.7"
```

`make edge-render` then emits Caddy's `trusted_proxies static ...` and forwards
`X-Forwarded-For` from `{client_ip}`. Keep the list to the exact proxies you control;
never use a broad private range.

## Operator drop-in sites

The main Caddyfile imports `config/proxy/sites.d/*.caddy` last. The directory is
gitignored except for its `.gitkeep`, so operators can proxy additional local services
through the same edge without editing tracked files:

```caddyfile
# config/proxy/sites.d/status.example.org.caddy
status.example.org {
    import cms_tls
    import cms_headers
    import cms_log
    reverse_proxy 192.0.2.10:3000 {
        import cms_forward_headers
        import cms_proxy_direct
    }
}
```

The snippets `cms_tls`, `cms_headers`, `cms_log`, `cms_forward_headers`,
`cms_proxy_direct` and `cms_proxy_trusted` are defined in `config/proxy/Caddyfile`.
A drop-in hostname must be covered by the certificate it serves.

## External-proxy mode

Set `PROXY_MODE = "external"` in `config.toml` `[infra]` (also selectable in the
`./cms setup` / `./cms update` config walk). Then the edge binds no host 80/443 ports
and the CMS upstreams stay on their loopback ports (`127.0.0.1`). `./cms config sync`,
`./cms setup` and `make edge` print the header contract:

```text
Host: <original host>
X-Forwarded-For: <client IP>
X-Forwarded-Proto: <http|https>
X-CMS-Trusted-Proxy: <FORWARDED_TRUST_MARKER>
```

Loopback upstreams are the values of `CONTEST_PORT_EXTERNAL` (default 8888),
`ADMIN_NEXT_PORT_EXTERNAL` (default 8891), `ADMIN_PORT_EXTERNAL` (default 8889) and
`RANKING_PORT_EXTERNAL` (default 8890). Configure your own reverse proxy to send those
four headers and point it at the loopback ports; no vendor-specific proxy automation is
shipped.

The legacy nginx domain stack (`docker-compose.domain.yml`, `make domain`, `make waf`,
`./cms domain ...`) and its ModSecurity files remain available for existing hosts; the
Caddy stack is additive and default.

## Keys

| Key | Default | Meaning |
|---|---|---|
| `PROXY_MODE` | `caddy` | `caddy` runs the edge on 80/443; `external` skips the edge |
| `UPSTREAM_TRUSTED_PROXIES` | `""` | optional comma/space-separated upstream proxy IPs/CIDRs |
| `CROWDSEC_BOUNCER_KEY` | generated | shared CrowdSec bouncer key (`BOUNCER_KEY_CADDY` + Caddy) |
| `FORWARDED_TRUST_MARKER` | `""` | value stamped as `X-CMS-Trusted-Proxy` |
| `PROXY_MAX_BODY_SIZE` | `100M` | rendered as Caddy `request_body max_size` bytes |
| `DOMAIN_NGINX_HTTP_PORT` / `DOMAIN_NGINX_HTTPS_PORT` | `80` / `443` | host ports published to Caddy 8080 / 8443 |
| `HSTS_MAX_AGE` / `HSTS_PRELOADED` | `31536000` / `0` | HSTS policy |
