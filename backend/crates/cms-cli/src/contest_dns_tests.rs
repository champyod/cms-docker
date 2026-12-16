//! The unit tests for `cms_cli::contest_dns`: the argument loop's forms, the anchored name match,
//! the health gate's timeout arithmetic and the exact text the script printed.

use super::*;

fn args(words: &[&str]) -> Vec<String> {
    words.iter().map(|word| (*word).to_owned()).collect()
}

#[test]
fn the_container_match_is_a_whole_line() {
    assert!(names_include("cms-nginx-contest\n"));
    assert!(names_include("cms-database\ncms-nginx-contest\ncms-monitor\n"));
    assert!(!names_include("cms-nginx-contest-2\n"));
    assert!(!names_include("x-cms-nginx-contest\n"));
    assert!(!names_include(""));
}

#[test]
fn the_argument_loop_is_the_scripts() {
    assert!(matches!(parse_args(&[], None), Parsed::Mode(mode) if mode == "restart"));
    assert!(matches!(parse_args(&[], Some("")), Parsed::Mode(mode) if mode == "restart"));
    assert!(matches!(parse_args(&[], Some("reload")), Parsed::Mode(mode) if mode == "reload"));
    assert!(matches!(parse_args(&args(&["--mode", "none"]), None), Parsed::Mode(mode) if mode == "none"));
    assert!(matches!(parse_args(&args(&["--mode=reload"]), None), Parsed::Mode(mode) if mode == "reload"));
    assert!(matches!(parse_args(&args(&["--mode="]), None), Parsed::Mode(mode) if mode.is_empty()));
    assert!(matches!(parse_args(&args(&["--mode", "bogus"]), None), Parsed::Mode(mode) if mode == "bogus"));
    assert!(matches!(parse_args(&args(&["-h"]), None), Parsed::Usage));
    assert!(matches!(parse_args(&args(&["--help"]), None), Parsed::Usage));
    assert!(matches!(parse_args(&args(&["--mode"]), None), Parsed::ShiftFail));
    assert!(matches!(
        parse_args(&args(&["--wat"]), None),
        Parsed::Fail(line) if line == "[FAIL] unknown argument: --wat"
    ));
}

#[test]
fn a_later_mode_word_wins_and_help_wins_over_it() {
    assert!(matches!(
        parse_args(&args(&["--mode", "none", "--mode=reload"]), None),
        Parsed::Mode(mode) if mode == "reload"
    ));
    assert!(matches!(
        parse_args(&args(&["--mode", "none", "--help"]), None),
        Parsed::Usage
    ));
}

#[test]
fn the_health_gate_times_out_after_the_script_arithmetic() {
    let mut probes = 0_u32;
    let mut slept: Vec<u64> = Vec::new();
    let ok = wait_cws_healthy(&mut || true, &mut |seconds| slept.push(seconds));
    assert!(ok);
    assert_eq!(probes, 0);
    assert!(slept.is_empty());

    let mut attempts = 0_u32;
    let ok = wait_cws_healthy(
        &mut || {
            attempts += 1;
            attempts == 3
        },
        &mut |_| probes += 1,
    );
    assert!(ok);
    assert_eq!(probes, 2);

    let mut slept: Vec<u64> = Vec::new();
    let ok = wait_cws_healthy(&mut || false, &mut |seconds| slept.push(seconds));
    assert!(!ok);
    assert_eq!(slept.len() as u64, HEALTH_TIMEOUT / HEALTH_POLL);
    assert!(slept.iter().all(|seconds| *seconds == HEALTH_POLL));
}

#[test]
fn the_lines_are_the_scripts_bytes() {
    assert_eq!(NGINX_CONTAINER, "cms-nginx-contest");
    assert_eq!(CWS_CONTAINER, "cms-contest-web-server");
    assert_eq!(PS_ARGS, ["ps", "--format", "{{.Names}}"]);
    assert_eq!(
        INSPECT_ARGS,
        ["inspect", "-f", "{{.State.Health.Status}}", "cms-contest-web-server"]
    );
    assert_eq!(RELOAD_ARGS, ["exec", "cms-nginx-contest", "nginx", "-s", "reload"]);
    assert_eq!(MODE_ENV, "CONTEST_NGINX_REFRESH");
    assert_eq!(DEFAULT_MODE, "restart");
    assert_eq!(COMPOSE_VERSION_ARGS, ["compose", "version"]);
    assert_eq!(LEGACY_COMPOSE, "docker-compose");
    assert_eq!(COMPOSE_FILES, ["docker-compose.yml", "docker-compose.override.yml"]);
    assert_eq!(
        COMPOSE_PROFILES,
        ["--profile", "core", "--profile", "contest", "--profile", "proxy"]
    );
    assert_eq!(
        COMPOSE_UP_ARGS,
        ["up", "-d", "--no-deps", "--force-recreate", "nginx-proxy"]
    );
    assert_eq!(HEALTH_TIMEOUT, 120);
    assert_eq!(HEALTH_POLL, 5);
    assert_eq!(INFO_RESTART, "refreshing cms-nginx-contest (restart) after CWS recreate");
    assert_eq!(INFO_RELOAD, "refreshing cms-nginx-contest (reload) after CWS recreate");
    assert_eq!(INFO_NONE, "CONTEST_NGINX_REFRESH=none — skipping nginx refresh");
    assert_eq!(WARN_NO_FRONT_RESTART, "cms-nginx-contest not running — skipping restart");
    assert_eq!(WARN_NO_FRONT_RELOAD, "cms-nginx-contest not running — skipping nginx reload");
    assert_eq!(
        WARN_NOT_HEALTHY,
        "cms-contest-web-server not healthy — restarting nginx anyway (may need a second refresh)"
    );
    assert_eq!(USAGE, "Usage: ./cms contest-dns [--mode restart|reload|none]");
    assert_eq!(FAIL_UNKNOWN, "[FAIL] unknown argument");
    assert_eq!(FAIL_INVALID_MODE, "[FAIL] invalid mode");
}

#[test]
fn the_refusals_are_the_scripts_bytes_and_codes() {
    let mut out: Vec<String> = Vec::new();
    let mut err: Vec<String> = Vec::new();
    let verdict = decide(
        Path::new("/nonexistent"),
        &args(&["--mode", "bogus"]),
        &mut |line| out.push(line.to_owned()),
        &mut |line| err.push(line.to_owned()),
    );
    assert_eq!(verdict.code, 2);
    assert_eq!(verdict.stderr, vec!["[FAIL] invalid mode: bogus (expected restart|reload|none)".to_owned()]);
    assert!(verdict.stdout.is_empty());

    let verdict = decide(
        Path::new("/nonexistent"),
        &args(&["--wat"]),
        &mut |_| {},
        &mut |_| {},
    );
    assert_eq!(verdict.code, 2);
    assert_eq!(verdict.stderr, vec!["[FAIL] unknown argument: --wat".to_owned()]);

    let mut usage: Vec<String> = Vec::new();
    let verdict = decide(
        Path::new("/nonexistent"),
        &args(&["--help"]),
        &mut |_| {},
        &mut |line| usage.push(line.to_owned()),
    );
    assert_eq!(verdict.code, 0);
    assert!(verdict.stdout.is_empty());
    assert!(usage.is_empty());
    assert_eq!(USAGE, "Usage: ./cms contest-dns [--mode restart|reload|none]");

    let verdict = decide(Path::new("/nonexistent"), &args(&["--mode"]), &mut |_| {}, &mut |_| {});
    assert_eq!(verdict.code, 1);
    assert!(verdict.stdout.is_empty());
    assert!(verdict.stderr.is_empty());
}

#[test]
fn the_none_mode_prints_only_its_line() {
    let mut out: Vec<String> = Vec::new();
    let mut err: Vec<String> = Vec::new();
    let verdict = decide(
        Path::new("/nonexistent"),
        &args(&["--mode", "none"]),
        &mut |message| out.push(format!("[INFO] {message}")),
        &mut |message| err.push(format!("[WARN] {message}")),
    );
    assert_eq!(verdict.code, 0);
    assert_eq!(out, vec!["[INFO] CONTEST_NGINX_REFRESH=none — skipping nginx refresh".to_owned()]);
    assert!(err.is_empty());
    assert!(verdict.stderr.is_empty());
}

#[test]
fn the_compose_flags_follow_the_files_present() {
    let tree = std::env::temp_dir().join(format!("cms-contest-dns-flags-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tree);
    std::fs::create_dir_all(&tree).expect("temp tree");
    assert!(compose_flags(&tree).is_empty());
    std::fs::write(tree.join("docker-compose.override.yml"), "services: {}\n").expect("override");
    assert_eq!(compose_flags(&tree), vec!["-f".to_owned(), "docker-compose.override.yml".to_owned()]);
    std::fs::write(tree.join("docker-compose.yml"), "services: {}\n").expect("compose");
    assert_eq!(
        compose_flags(&tree),
        vec![
            "-f".to_owned(),
            "docker-compose.yml".to_owned(),
            "-f".to_owned(),
            "docker-compose.override.yml".to_owned()
        ]
    );
    let _ = std::fs::remove_dir_all(&tree);
}

#[test]
fn a_spawn_failure_is_the_shells_failure_code() {
    let missing = Command::new("/nonexistent/cms-contest-dns-no-such-tool")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
    assert_eq!(exit_code(missing), 1);
}
