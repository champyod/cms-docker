//! The unit tests for `cms_cli::contest_create`: the name allowlist, the fixed text (usage, plan
//! lines, ending) byte for byte, the query argv both tools get, and the python program's last
//! line and trailing-newline strip.

use super::*;
use crate::contest_script::PYTHON_PROGRAM;

#[test]
fn the_name_allowlist_is_cookie_token_safe() {
    assert!(name_allowed("practice-2024"));
    assert!(name_allowed("advanced_2024"));
    assert!(name_allowed("A"));
    assert!(!name_allowed(""));
    assert!(!name_allowed("bad name!"));
    assert!(!name_allowed("a/b"));
    assert!(!name_allowed("a.b"));
    assert!(!name_allowed("naïve"));
}

#[test]
fn the_yaml_queries_are_the_scripts_strings_in_order() {
    let query = field_query(Tool::Yaml, 1, FIELDS[4], "contests.yaml");
    assert_eq!(query.program, "yq");
    assert_eq!(
        query.args,
        vec![
            ".contests[1].token_mode // \"disabled\"".to_owned(),
            "contests.yaml".to_owned()
        ]
    );
    assert_eq!(
        query_command(Tool::Yaml, ".contests | length", "contests.yaml"),
        vec![
            "yq".to_owned(),
            ".contests | length".to_owned(),
            "contests.yaml".to_owned()
        ]
    );
}

#[test]
fn the_json_queries_carry_dash_r_and_the_count_query_does_not() {
    let query = field_query(Tool::Json, 0, FIELDS[0], "contests.json");
    assert_eq!(query.program, "jq");
    assert_eq!(
        query.args,
        vec![
            "-r".to_owned(),
            ".contests[0].name".to_owned(),
            "contests.json".to_owned()
        ]
    );
    assert_eq!(
        query_command(Tool::Json, ".contests | length", "contests.json"),
        vec![
            "jq".to_owned(),
            ".contests | length".to_owned(),
            "contests.json".to_owned()
        ]
    );
}

#[test]
fn the_usage_renders_the_operators_command_name() {
    let text = usage("./cms contest create");
    assert!(text.starts_with(
        "Usage: ./cms contest create [OPTIONS]\n\nCreate multiple CMS contests from a batch file\n"
    ));
    assert!(text.contains("\n  ./cms contest create --file contests.yaml\n"));
    assert!(text.contains("\n  ./cms contest create -f contests.json --dry-run\n"));
    assert!(text.ends_with("    token_gen_time: 30\n"));
}

#[test]
fn the_banner_and_the_endings_are_the_scripts_coloured_bytes() {
    assert_eq!(
        head("contests.yaml", "yaml"),
        "\u{1b}[0;32mBatch Contest Creator\u{1b}[0m\nFile: contests.yaml\nType: yaml\n\n"
    );
    assert_eq!(
        ending(true),
        "\u{1b}[1;33mDry run complete. No contests were created.\u{1b}[0m\n"
    );
    let success = ending(false);
    assert!(success.starts_with("\u{1b}[0;32m\u{2713} All contests created successfully!\u{1b}[0m\n\nAccess the contests at:\n"));
    assert!(success.contains("Admin Panel: http://127.0.0.1:8891 (loopback on the host"));
    assert!(success.ends_with("Classic Admin: http://your-server:8889\n"));
}

#[test]
fn the_plan_lines_print_the_five_fields() {
    let values: [String; 9] = std::array::from_fn(|slot| match slot {
        0 => "practice-2024".to_owned(),
        1 => "A practice contest".to_owned(),
        2 => "2024-03-01T10:00:00".to_owned(),
        3 => "2024-03-01T12:00:00".to_owned(),
        4 => "finite".to_owned(),
        _ => String::new(),
    });
    assert_eq!(
        plan_lines(&values),
        "  [DRY RUN] Would create:\n    Name: practice-2024\n    Description: A practice contest\n    Start: 2024-03-01T10:00:00\n    End: 2024-03-01T12:00:00\n    Token Mode: finite\n"
    );
}

#[test]
fn the_python_program_is_the_quoted_heredoc_without_the_trailing_newline() {
    assert!(
        PYTHON_PROGRAM
            .starts_with("import datetime\nimport sys\nfrom cms.db import Contest, SessionGen\n")
    );
    assert!(PYTHON_PROGRAM.contains("    session.commit()\n"));
    assert!(
        PYTHON_PROGRAM.ends_with(
            "    print(f\"\u{2713} Created contest: {contest.name} (ID: {contest.id})\")"
        )
    );
    assert!(!PYTHON_PROGRAM.ends_with('\n'));
    assert_eq!(PYTHON_PROGRAM.len(), 1073);
}
