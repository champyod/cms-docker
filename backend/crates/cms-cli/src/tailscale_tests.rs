//! The unit tests for `cms_cli::tailscale` and `cms_cli::tailscale_script`: the DNSName sed step and
//! the serve map defaults (the script's empty-value fallbacks).

use super::*;
use crate::tailscale_script as s;

#[test]
fn the_first_dns_name_takes_the_first_quoted_value_after_the_sed() {
    let json = "{\"Self\":{\"DNSName\":\"node.tailnet.ts.net.\"},\"Peer\":{\"DNSName\":\"other.\"}}";
    let first = dns_names_in(json).into_iter().next().unwrap();
    assert_eq!(dns_name_value(&first), "node.tailnet.ts.net.");
    assert_eq!(dns_name_value("[bad\"x").len(), 6);
    assert_eq!(dns_name_value("a\"b\"c\""), "c");
}

#[test]
fn the_serve_map_reads_the_env_with_defaults_for_the_https_ports_only() {
    let env = |key: &str| match key {
        "TS_HTTPS_PANEL" => Some("9443".to_owned()),
        "ADMIN_NEXT_PORT_EXTERNAL" => Some("9901".to_owned()),
        "TS_HTTPS_CLASSIC" => Some(String::new()),
        "RANKING_PORT_EXTERNAL" => Some(String::new()),
        _ => None,
    };
    let rows = s::serve_map(std::path::Path::new("."), &env);
    assert_eq!(rows[0].https_port, "9443");
    assert_eq!(rows[0].backend_port, "9901");
    assert_eq!(rows[1].https_port, "8844");
    assert_eq!(rows[1].backend_port, "");
    assert_eq!(rows[2].https_port, "8845");
    assert_eq!(rows[2].backend_port, "");
    assert_eq!(rows[2].label, "ranking");
}

#[test]
fn the_serve_map_without_an_env_file_is_all_defaults_and_empty_backends() {
    let rows = s::serve_map(std::path::Path::new("/nonexistent"), &|_| None);
    let https: Vec<&str> = rows.iter().map(|row| row.https_port.as_str()).collect();
    assert_eq!(https, vec!["8843", "8844", "8845"]);
    assert!(rows.iter().all(|row| row.backend_port.is_empty()));
}

#[test]
fn the_serve_argv_is_the_scripts_own() {
    assert_eq!(
        s::serve_up_args("8843", "8891"),
        vec!["serve", "--bg", "--https=8843", "http://127.0.0.1:8891"]
    );
    assert_eq!(s::serve_off_args("8844"), vec!["serve", "--https=8844", "off"]);
    assert_eq!(
        s::privileged_tailscale_args(&s::serve_off_args("8845")),
        vec!["tailscale", "serve", "--https=8845", "off"]
    );
}

#[test]
fn the_messages_are_the_scripts_bytes() {
    assert_eq!(
        s::removing("8843", "admin-panel"),
        "removing serve on :8843 (admin-panel)"
    );
    assert_eq!(
        s::serve_failed("classic-admin", "8844"),
        "failed to register serve for classic-admin (port 8844)"
    );
    assert_eq!(s::would_serve("8845", "8891"), "  would run: tailscale serve --bg --https=8845 http://127.0.0.1:8891");
    assert_eq!(s::would_off("8845"), "  would run: tailscale serve --https=8845 off");
    assert_eq!(
        s::key_absent("ADMIN_BIND_IP"),
        "ADMIN_BIND_IP is absent from config.toml — run './cms config sync' to add it, then retry --hide-ports"
    );
    assert_eq!(s::key_not_found("RANKING_BIND_IP", "config.toml"), "RANKING_BIND_IP not found in config.toml — refusing to append an unread key");
    assert_eq!(s::USAGE_VERB, "usage: ./cms tailscale [setup [--hide-ports] [--redeploy]|remove|status]");
    assert_eq!(s::STATUS_UNAVAILABLE, "unable to query tailscale serve status");
    assert_eq!(s::PLANNED_HEADER, "Planned mapping:");
    assert_eq!(s::DEFAULT_RANKING_BACKEND, "8891");
}
