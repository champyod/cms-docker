use std::path::PathBuf;

use cms_svc::ServiceConfig;

const CONFIG: &str = r#"
[global]
backdoor = false
log_dir = "/var/local/log/cms"

[services]
ScoringService = [["0.0.0.0", 28500]]

[database]
url = "postgresql+psycopg2://cmsuser:pw@127.0.0.1:5432/cmsdb"

[rpc]
secret = "capture-secret-placeholder"
allow_backdoor = false
"#;

fn write_config(name: &str, text: &str) -> PathBuf {
    let directory = std::env::temp_dir().join(format!("cms-svc-config-{}", std::process::id()));
    std::fs::create_dir_all(&directory).expect("temp dir");
    let path = directory.join(format!("{name}.toml"));
    std::fs::write(&path, text).expect("write config");
    path
}

#[test]
fn the_config_carries_the_type_shard_contest_secret_and_log_dir() {
    let path = write_config("full", CONFIG);
    let config =
        ServiceConfig::from_file(&path, "ScoringService".to_owned(), 2, Some(7)).expect("parse");
    assert_eq!(config.type_name, "ScoringService");
    assert_eq!(config.shard, 2);
    assert_eq!(config.contest_id, Some(7));
    assert_eq!(config.log_dir, PathBuf::from("/var/local/log/cms"));
    assert_eq!(
        config.rpc_secret.as_deref(),
        Some("capture-secret-placeholder")
    );
    assert!(!config.allow_backdoor);
    std::fs::remove_file(path).expect("clean up");
}

#[test]
fn a_config_without_a_log_dir_is_refused() {
    let path = write_config("no-log-dir", "[global]\nbackdoor = false\n");
    let error =
        ServiceConfig::from_file(&path, "LogService".to_owned(), 0, None).expect_err("no log_dir");
    assert!(error.to_string().contains("global.log_dir"));
    std::fs::remove_file(path).expect("clean up");
}

#[test]
fn a_config_that_is_not_toml_is_refused() {
    let path = write_config("not-toml", "this is not toml\n");
    let error =
        ServiceConfig::from_file(&path, "LogService".to_owned(), 0, None).expect_err("malformed");
    assert!(error.to_string().contains("not valid TOML"));
    std::fs::remove_file(path).expect("clean up");
}
