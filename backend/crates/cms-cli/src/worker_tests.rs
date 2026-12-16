//! The unit tests for `cms_cli::worker` and `cms_cli::worker_script`: the `row_value` decoder, the
//! section-scoped key read, the status cells and the list row format.

use super::*;
use crate::worker_script as s;

#[test]
fn row_value_cuts_the_comment_before_it_strips_one_quote_layer() {
    assert_eq!(s::row_value(" \"0.0.0.0:26000\" "), "0.0.0.0:26000");
    assert_eq!(s::row_value("'10.0.0.5:26001' # note"), "10.0.0.5:26001");
    assert_eq!(s::row_value(" 1G\r"), "1G");
    assert_eq!(s::row_value("\"1.5"), "\"1.5");
    assert_eq!(s::row_value("\"\""), "");
}

#[test]
fn registry_keys_reads_only_the_named_section() {
    let toml = "[core]\nWORKER_9 = \"a:1\"\n[worker]\nWORKER_1 = \"h:26001\" # c\n  WORKER_0 = \"0.0.0.0:26000\"\nWORKER_SHARD1_LOCAL = 1\n[other]\nWORKER_2 = \"b:2\"\n";
    let rows = s::registry_keys(toml, s::WORKER_KEY, s::WORKER_SECTION);
    let keys: Vec<&str> = rows.iter().map(|(k, _)| k.as_str()).collect();
    assert_eq!(keys, vec!["WORKER_1", "WORKER_0"]);
    assert_eq!(rows[0].1, " \"h:26001\" # c");
    let flat = s::registry_keys("WORKER_3=1.2.3.4:3\nOTHER=1\nWORKER_4 = x\n", s::WORKER_KEY, "");
    let keys: Vec<&str> = flat.iter().map(|(k, _)| k.as_str()).collect();
    assert_eq!(keys, vec!["WORKER_3", "WORKER_4"]);
}

#[test]
fn the_literal_key_read_finds_a_key_in_either_registry() {
    let text = "[worker]\nWORKER_MEMORY_LIMIT = \"768M\"\nWORKER_SHARD1_CPU = \"2\" # twice\n";
    let rows = s::registry_keys(text, "WORKER_MEMORY_LIMIT", "worker");
    assert_eq!(rows, vec![("WORKER_MEMORY_LIMIT".to_owned(), " \"768M\"".to_owned())]);
    let cpu = s::registry_keys(text, "WORKER_SHARD1_CPU", "worker");
    assert_eq!(s::row_value(&cpu[0].1), "2");
    assert!(s::registry_keys(text, "WORKER_SHARD2_CPU", "worker").is_empty());
}

#[test]
fn the_status_cells_are_the_scripts_colours_and_glyphs() {
    assert_eq!(s::status_cell("running", "healthy"), "\x1b[32m● UP\x1b[0m");
    assert_eq!(s::status_cell("running", "none"), "\x1b[32m● UP\x1b[0m");
    assert_eq!(s::status_cell("running", "starting"), "\x1b[33m◐ STARTING\x1b[0m");
    assert_eq!(s::status_cell("running", "unhealthy"), "\x1b[31m▲ UNHEALTHY\x1b[0m");
    assert_eq!(s::status_cell("exited", ""), "\x1b[31m▲ EXITED\x1b[0m");
    assert_eq!(s::status_cell("dead", ""), "\x1b[31m▲ EXITED\x1b[0m");
    assert_eq!(s::status_cell("absent", ""), "\x1b[2m○ -\x1b[0m");
    assert_eq!(s::status_cell("paused", ""), "\x1b[33m◐ paused\x1b[0m");
}

#[test]
fn the_list_header_and_row_columns_are_padded_like_the_script() {
    assert_eq!(
        s::LIST_HEADER,
        "shard  host                     port   scope   memory     cpus   state"
    );
    let row: Vec<String> = ["0", "0.0.0.0", "26000", "1", "1G", "0.5"]
        .iter()
        .map(|v| (*v).to_owned())
        .collect();
    let line = s::list_row(&row, "absent", "");
    assert_eq!(
        line,
        "0      0.0.0.0                  26000  local   1G         0.5    \x1b[2m○ -\x1b[0m"
    );
    let remote: Vec<String> = ["1", "10.0.0.5", "26001", "0", "768M", "2"]
        .iter()
        .map(|v| (*v).to_owned())
        .collect();
    let line = s::list_row(&remote, "running", "healthy");
    assert_eq!(
        line,
        "1      10.0.0.5                 26001  remote  768M       2      \x1b[32m● UP\x1b[0m"
    );
}

#[test]
fn the_messages_are_the_scripts_bytes() {
    assert_eq!(s::bad_port("2", "h:notaport"), "skipping bad port: WORKER_2=h:notaport");
    assert_eq!(
        s::drift_toml_only("1"),
        "shard 1 is in config.toml but not in the .env render — run ./cms config sync"
    );
    assert_eq!(
        s::drift_env_only("7", "10.0.0.7:26007"),
        "shard 7 exists only in .env (10.0.0.7:26007) and no config.toml row backs it - not in the fleet"
    );
    assert_eq!(
        s::drift_mismatch("2", "a:1", "b:2"),
        "shard 2: .env=a:1 vs config.toml=b:2"
    );
    assert_eq!(s::ENV_MISSING, ".env missing — run ./cms config sync first");
    assert_eq!(s::CONFIG_MISSING, "config.toml missing — run ./cms config sync first");
    assert_eq!(
        s::USAGE_VERB,
        "usage: ./cms worker [tui|attach [spec host port-spec]|deploy [all|shard|spec]|stop [all|shard|spec]|list]"
    );
    assert_eq!(
        s::TUI_NEEDS_TTY,
        "interactive TUI needs a terminal — use: ./cms worker deploy|stop|list"
    );
}

#[test]
fn numeric_keys_sort_by_value_and_keep_the_first_of_equal_values() {
    assert!(numeric_key("2") < numeric_key("10"));
    assert_eq!(numeric_key("abc"), (0, "abc".to_owned()));
    assert!(numeric_key("abc") < numeric_key("1"));
}
