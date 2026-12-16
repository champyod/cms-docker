//! The fixed text and argv of `./cms contest-dns`, as `scripts/__contest_dns_refresh.sh` wrote them:
//! the log lines, the usage line (re-baselined to the command the operator types, like the
//! funnel/tailscale classes), the docker and compose argv, and the health gate's constants.

/// The contest front the refresh acts on.
pub const NGINX_CONTAINER: &str = "cms-nginx-contest";
/// The contest web server whose health gate the restart waits for.
pub const CWS_CONTAINER: &str = "cms-contest-web-server";
/// The `docker ps` argv that lists the running container names.
pub const PS_ARGS: [&str; 3] = ["ps", "--format", "{{.Names}}"];
/// The `docker inspect` argv that reads the web server's health word.
pub const INSPECT_ARGS: [&str; 4] = [
    "inspect",
    "-f",
    "{{.State.Health.Status}}",
    "cms-contest-web-server",
];
/// The reload argv run inside the contest front.
pub const RELOAD_ARGS: [&str; 5] = ["exec", "cms-nginx-contest", "nginx", "-s", "reload"];
/// The environment variable that supplies the mode when no `--mode` is given.
pub const MODE_ENV: &str = "CONTEST_NGINX_REFRESH";
/// The mode a run with no `--mode` and no environment override uses.
pub const DEFAULT_MODE: &str = "restart";
/// The `docker compose version` argv that decides which compose command is available.
pub const COMPOSE_VERSION_ARGS: [&str; 2] = ["compose", "version"];
/// The legacy compose binary, used when `docker compose version` fails.
pub const LEGACY_COMPOSE: &str = "docker-compose";
/// The compose files the flags are read from, relative to the repo root, in the order the flags
/// name them.
pub const COMPOSE_FILES: [&str; 2] = ["docker-compose.yml", "docker-compose.override.yml"];
/// The profiles the contest front's own profile needs enabled.
pub const COMPOSE_PROFILES: [&str; 6] = ["--profile", "core", "--profile", "contest", "--profile", "proxy"];
/// The recreate argv: recreate, never restart, so a compose-file change reaches the container.
pub const COMPOSE_UP_ARGS: [&str; 5] = ["up", "-d", "--no-deps", "--force-recreate", "nginx-proxy"];
/// The health gate timeout, in seconds: `wait_cws_healthy 120`.
pub const HEALTH_TIMEOUT: u64 = 120;
/// The poll interval the health gate sleeps between probes.
pub const HEALTH_POLL: u64 = 5;
/// The `[INFO]` line the restart mode prints.
pub const INFO_RESTART: &str = "refreshing cms-nginx-contest (restart) after CWS recreate";
/// The `[INFO]` line the reload mode prints.
pub const INFO_RELOAD: &str = "refreshing cms-nginx-contest (reload) after CWS recreate";
/// The `[INFO]` line the none mode prints.
pub const INFO_NONE: &str = "CONTEST_NGINX_REFRESH=none — skipping nginx refresh";
/// The `[WARN]` line when the contest front is not running in restart mode.
pub const WARN_NO_FRONT_RESTART: &str = "cms-nginx-contest not running — skipping restart";
/// The `[WARN]` line when the contest front is not running in reload mode.
pub const WARN_NO_FRONT_RELOAD: &str = "cms-nginx-contest not running — skipping nginx reload";
/// The `[WARN]` line when the web server never became healthy: the restart goes ahead anyway.
pub const WARN_NOT_HEALTHY: &str =
    "cms-contest-web-server not healthy — restarting nginx anyway (may need a second refresh)";
/// The usage line the script printed with its own `$0`; the captures say `./cms contest-dns`.
pub const USAGE: &str = "Usage: ./cms contest-dns [--mode restart|reload|none]";
/// The refusal for an argument the script does not parse: exit 2.
pub const FAIL_UNKNOWN: &str = "[FAIL] unknown argument";
/// The refusal for a mode outside restart|reload|none: exit 2.
pub const FAIL_INVALID_MODE: &str = "[FAIL] invalid mode";
