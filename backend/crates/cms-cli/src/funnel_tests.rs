//! The unit tests for `cms_cli::funnel` and `cms_cli::funnel_script`: the raw `.env` read, the
//! DNSName extraction, the htpasswd line match, the row printf padding and the awk pass over a
//! rendered config.

use super::*;
use crate::funnel_script::{
    self as s, dns_names_in, first_user, has_valid_line, identity_for_config, unrewritten_listens,
};

#[test]
fn the_raw_env_read_takes_the_first_line_and_trims_spaces_tabs_and_cr() {
    let text = "FUNNEL_ENABLED = true\r\nFUNNEL_ENABLED=true\nFUNNEL_PUBLIC_ADMIN_PORT= 9443 \n";
    assert_eq!(raw_env_value(text, "FUNNEL_ENABLED").as_deref(), Some("true"));
    assert_eq!(raw_env_value("FUNNEL_ENABLED=true\n", "FUNNEL_ENABLED").as_deref(), Some("true"));
    assert_eq!(raw_env_value(text, "FUNNEL_PUBLIC_ADMIN_PORT").as_deref(), Some("9443"));
    assert_eq!(raw_env_value(text, "MISSING"), None);
    // No unquote: quotes are part of the raw value.
    assert_eq!(
        raw_env_value("FUNNEL_ENABLED=\"true\"\n", "FUNNEL_ENABLED").as_deref(),
        Some("\"true\"")
    );
}

#[test]
fn the_dns_name_is_the_first_quoted_value_with_dots_removed() {
    let json = r#"{"Self":{"DNSName":"node.tailnet.ts.net."},"Peer":{"DNSName":"other.tailnet.ts.net."}}"#;
    assert_eq!(dns_names_in(json).first().map(String::as_str), Some("node.tailnet.ts.net."));
    let spaced = "  \"DNSName\":   \"a.b.c.\" ";
    assert_eq!(dns_names_in(spaced), vec!["a.b.c.".to_owned()]);
    assert_eq!(dns_names_in("no dns here"), Vec::<String>::new());
    assert_eq!(
        "node.tailnet.ts.net.".replace('.', ""),
        "nodetailnettsnet"
    );
}

#[test]
fn the_htpasswd_line_needs_a_word_run_and_a_colon() {
    assert!(has_valid_line("admin:$apr1$x$y\n"));
    assert!(has_valid_line("a.b_c:hash\n"));
    assert!(has_valid_line("empty:\n"));
    assert!(!has_valid_line("admin\n"));
    assert!(!has_valid_line("admin x:y\n"));
    assert!(!has_valid_line(":hash\n"));
    assert!(!has_valid_line(""));
    assert_eq!(first_user("admin:$apr1$x$y\nbob:x\n"), "admin");
    assert_eq!(first_user("admin"), "admin");
}

#[test]
fn the_url_rows_are_padded_to_six_columns_and_carry_the_label() {
    let row = s::Row {
        public_port: "8443".to_owned(),
        listen: "8892".to_owned(),
        label: "admin-panel",
    };
    assert_eq!(
        row.public_url("nodetailnettsnet"),
        "  https://nodetailnettsnet:8443   admin-panel"
    );
    assert_eq!(
        row.planned(),
        "  https://<node>.ts.net:8443   -> 127.0.0.1:8892   (admin-panel)"
    );
    let ranking = s::Row {
        public_port: "10000".to_owned(),
        listen: "8893".to_owned(),
        label: "ranking",
    };
    assert_eq!(
        ranking.planned(),
        "  https://<node>.ts.net:10000  -> 127.0.0.1:8893   (ranking)"
    );
}

#[test]
fn the_identity_label_is_padded_to_twenty_eight_columns() {
    assert_eq!(s::identity_label(), "  client identity:            ");
    assert_eq!(s::identity_label().len(), 30);
}

#[test]
fn a_config_without_the_rule_reports_the_listen_line_and_passes_with_it() {
    let good = "server {\n    listen 8892;\n    server_name _;\n    real_ip_header X-Forwarded-For;\n}\nserver {\n    listen 8893;\n    real_ip_header X-Forwarded-For;\n}\n";
    assert_eq!(identity_for_config(good), format!("{}PASS (both funnel gateways rewrite the client from the trusted hop)", s::identity_label()));
    let bad = "server {\n    listen 8892;\n    server_name _;\n}\n";
    assert_eq!(
        identity_for_config(bad),
        format!("{}WARN (a funnel gateway keeps the shared peer address: listen8892;)", s::identity_label())
    );
    let two = "server {\n    listen 8892;\n}\nserver {\n    listen 8893;\n}\n";
    assert_eq!(
        identity_for_config(two),
        format!("{}WARN (a funnel gateway keeps the shared peer address: listen8892; listen8893;)", s::identity_label())
    );
    let none = "server {\n    listen 8888;\n}\n";
    assert_eq!(
        identity_for_config(none),
        format!("{}NOT RENDERED (FUNNEL_ENABLED is false, so no funnel gateway exists)", s::identity_label())
    );
}

#[test]
fn the_awk_pass_starts_at_server_blocks_and_counts_braces() {
    let nested = "server {\n    listen 8892;\n    location / {\n        proxy_pass http://x;\n    }\n}\n";
    assert_eq!(unrewritten_listens(nested), vec!["    listen 8892;".to_owned()]);
    let with_header = "server {\n    listen 8893;\n    real_ip_header X-Forwarded-For;\n}\n";
    assert!(unrewritten_listens(with_header).is_empty());
    let outside = "http {\n    listen 8892;\n}\n";
    assert!(unrewritten_listens(outside).is_empty());
    let ssl = "server {\n    listen 8892 ssl;\n}\n";
    assert_eq!(unrewritten_listens(ssl), vec!["    listen 8892 ssl;".to_owned()]);
}

#[test]
fn the_tailscale_argv_is_the_scripts_own() {
    assert_eq!(
        s::funnel_up_args("8443", "8892"),
        vec!["funnel", "--bg", "--https=8443", "http://127.0.0.1:8892"]
    );
    assert_eq!(s::funnel_off_args("8443"), vec!["funnel", "--https=8443", "off"]);
    assert_eq!(
        s::funnel_line("8443", "8892", "admin-panel"),
        "funnel :8443 -> 127.0.0.1:8892 (admin-panel, basic-auth protected)"
    );
    assert_eq!(
        s::registration_failed("ranking"),
        "funnel registration failed for ranking — check that funnel is allowed in your tailnet ACL policy"
    );
    assert_eq!(s::removing("8443", "admin-panel"), "removing funnel on :8443 (admin-panel)");
    assert_eq!(s::attempt_warning(2), "password must be at least 8 characters (attempt 2/3)");
}

#[test]
fn the_usage_lines_name_the_operator_command() {
    assert_eq!(s::USAGE_PASSWD, "usage: ./cms funnel passwd <user> [password]");
    assert_eq!(
        s::USAGE_VERB,
        "usage: ./cms funnel [setup|remove|status|passwd <user> [pw]]"
    );
}
