//! `./cms status`: the live service dashboard `scripts/__status.sh` printed, answered here in Rust.
//! Docker is spawned with the script's argv; the container list and host-privilege rows are filtered
//! the way its awk/grep pipeline did (compose *service* label inside `,a,b,`, dot-escaped anchored
//! name), and the exit code is `docker system df -v | grep cms`'s: 0 when a line matches, else 1.

use std::io::{self, Write};
use std::process::{Command, ExitCode, Output, Stdio};

/// The banner rule the script printed above every section (67 `=`).
pub const RULE: &str = "===================================================================";
/// The container the host-privilege row allows to run privileged; anything else is a regression.
pub const DECLARED_EXCEPTION: &str = "worker";

/// One stack section: its title and the compose services it lists.
pub struct Stack {
    pub title: &'static str,
    pub services: &'static [&'static str],
}

/// The sections in the script's order.
pub const STACKS: &[Stack] = &[
    Stack { title: "Core Services:", services: &["database", "log-service", "resource-service", "scoring-service", "checker-service"] },
    Stack { title: "Admin Services:", services: &["admin-panel-next", "admin-web-server", "ranking-web-server"] },
    Stack { title: "Contest Services:", services: &["evaluation-service", "proxy-service", "contest-web-server", "nginx-proxy"] },
    Stack { title: "Worker Services:", services: &["worker"] },
    Stack { title: "Monitor Services:", services: &["monitor"] },
];

/// `docker ps --format '{{.Names}}\t{{.Label "com.docker.compose.service"}}'`: the name list the
/// label filter reads. Empty when docker cannot run, the way an empty pipeline feeds awk.
fn ps_names() -> String {
    capture(&[
        "ps",
        "--format",
        "{{.Names}}\t{{.Label \"com.docker.compose.service\"}}",
    ])
}

fn capture(args: &[&str]) -> String {
    Command::new("docker")
        .args(args)
        .output()
        .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
        .unwrap_or_default()
}

/// The awk filter's match: the label is wrapped in commas and looked up inside the comma-wrapped
/// wanted list, so `worker-2` never matches `worker` and an empty label never matches anything.
pub fn label_wanted(wanted: &str, label: &str) -> bool {
    wanted.contains(&format!(",{label},"))
}

/// The names the awk pipeline would print, in the order `docker ps` printed them: a line whose
/// second tab-separated field is a wanted label contributes its first field.
pub fn matching_names(names: &str, services: &[&str]) -> Vec<String> {
    let wanted = format!(",{},", services.join(","));
    names
        .lines()
        .filter_map(|line| line.split('\t').nth(1).map(|label| (line, label)))
        .filter(|(_, label)| label_wanted(&wanted, label))
        .filter_map(|(line, _)| line.split('\t').next())
        .filter(|name| !name.is_empty())
        .map(str::to_owned)
        .collect()
}

/// `--filter "name=^${name//./\\.}$"`: the anchored name pattern with every dot escaped, so a dot is
/// a literal and `cms.database` cannot match `cmsXdatabase`.
pub fn name_filter(name: &str) -> String {
    format!("name=^{}$", name.replace('.', "\\."))
}

/// `stack_containers`: the stack's services filtered from the ps table, then the display table for
/// the collected names, `(none running)` when it has no container.
fn stack_containers(compose_file: &str, services: &[&str]) {
    if services.is_empty() {
        println!("  (no services named for {compose_file})");
        return;
    }
    let names: Vec<String> = matching_names(&ps_names(), services);
    if names.is_empty() {
        println!("  (none running)");
        return;
    }
    let mut argv: Vec<String> = vec![
        "ps".into(),
        "--format".into(),
        "table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}".into(),
    ];
    for name in &names {
        argv.push("--filter".into());
        argv.push(name_filter(name));
    }
    display(&argv.iter().map(String::as_str).collect::<Vec<_>>());
}

/// The host-privilege row's verdict from the inspected lines: `name|flag|service`, one per
/// container. Only the literal `true` flag counts, the leading `/` is stripped from the name, and
/// `worker` is the declared exception: any other privileged container is an offender and wins over
/// the exception line. The returned line is what the script printed.
pub fn host_privilege_line(inspect: &str) -> String {
    let mut offenders: Vec<String> = Vec::new();
    let mut expected: Vec<String> = Vec::new();
    for line in inspect.lines() {
        let mut fields = line.split('|');
        let (name, flag, svc) = (
            fields.next().unwrap_or(""),
            fields.next().unwrap_or(""),
            fields.next().unwrap_or(""),
        );
        if name.is_empty() || flag != "true" {
            continue;
        }
        let bare = name.strip_prefix('/').unwrap_or(name);
        if svc == DECLARED_EXCEPTION {
            expected.push(bare.to_owned());
        } else {
            offenders.push(bare.to_owned());
        }
    }
    if !offenders.is_empty() {
        return format!(
            "  host privilege: WARN privileged outside the declared exception: {}",
            offenders.join(" ")
        );
    }
    if !expected.is_empty() {
        return format!(
            "  host privilege: PASS only the declared exception (worker: {})",
            expected.join(" ")
        );
    }
    "  host privilege: PASS none privileged".to_owned()
}

const UNKNOWN_FAILED: &str = "  host privilege: UNKNOWN (docker ps failed)";
const UNKNOWN_EMPTY: &str = "  host privilege: UNKNOWN (nothing running to inspect)";
const INSPECT_FORMAT: &str =
    "{{.Name}}|{{.HostConfig.Privileged}}|{{index .Config.Labels \"com.docker.compose.service\"}}";

/// `host_privilege`: `docker ps -q` failing is UNKNOWN, an empty list is UNKNOWN, otherwise one
/// `docker inspect` over every id with the three-field format and the verdict line above.
fn host_privilege() {
    let ids = match Command::new("docker")
        .args(["ps", "-q"])
        .stderr(Stdio::null())
        .output()
    {
        Ok(out) if out.status.success() => String::from_utf8_lossy(&out.stdout).into_owned(),
        _ => {
            println!("{UNKNOWN_FAILED}");
            return;
        }
    };
    let ids: Vec<&str> = ids.split_whitespace().collect();
    if ids.is_empty() {
        println!("{UNKNOWN_EMPTY}");
        return;
    }
    let mut args: Vec<&str> = vec!["inspect", "--format", INSPECT_FORMAT];
    args.extend(ids.iter().copied());
    let inspected = Command::new("docker")
        .args(&args)
        .stderr(Stdio::null())
        .output()
        .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
        .unwrap_or_default();
    println!("{}", host_privilege_line(&inspected));
}

/// A display command: stdout and stderr inherited, so the answer is verbatim and a docker that
/// cannot spawn costs nothing (the script's own line would name an unstable line number).
fn display(args: &[&str]) {
    let _ = Command::new("docker")
        .args(args)
        .stdin(Stdio::inherit())
        .status();
}

/// `docker system df -v | grep cms`: print the lines that contain `cms` and return the grep exit
/// status — 0 when one matched, 1 otherwise. An unknown subcommand's stdout is drained the way the
/// pipeline would, so it never reaches the terminal.
fn system_df_grep() -> u8 {
    let out: Output = match Command::new("docker")
        .args(["system", "df", "-v"])
        .stderr(Stdio::inherit())
        .output()
    {
        Ok(out) => out,
        Err(_) => return 1,
    };
    let text = String::from_utf8_lossy(&out.stdout);
    let mut matched = false;
    let mut stdout = io::stdout();
    for line in text.lines() {
        if line.contains("cms") {
            matched = true;
            let _ = writeln!(stdout, "{line}");
        }
    }
    let _ = stdout.flush();
    if matched { 0 } else { 1 }
}

fn banner(title: &str) {
    println!("{RULE}");
    println!("{title}");
    println!("{RULE}");
}

/// The whole dashboard in the script's order. Returns the exit code: 0 when the `cms` filter
/// matched a line of `docker system df -v`, 1 otherwise (the script's last pipeline).
pub fn run() -> u8 {
    banner("                    CMS Services Status");
    println!();
    for stack in STACKS {
        println!("{}", stack.title);
        stack_containers("docker-compose.yml", stack.services);
        println!();
    }
    host_privilege();
    println!();
    banner("                    Resource Usage");
    display(&[
        "stats",
        "--no-stream",
        "--format",
        "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.NetIO}}",
    ]);
    println!();
    banner("                    Network Status");
    display(&[
        "network",
        "inspect",
        "cms-network",
        "--format",
        "{{range .Containers}}{{.Name}}: {{.IPv4Address}}{{println}}{{end}}",
    ]);
    println!();
    banner("                    Volume Usage");
    display(&["volume", "ls", "--filter", "name=cms"]);
    println!();
    system_df_grep()
}

/// The binary's entry: runs the dashboard and returns the exit code.
pub fn exit_code() -> ExitCode {
    ExitCode::from(run())
}

#[cfg(test)]
#[path = "status_tests.rs"]
mod tests;
