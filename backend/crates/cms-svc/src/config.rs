use std::env;
use std::path::PathBuf;

use cms_shared::{Error, Result};

/// The configuration a service reads at start-up, taken from `CMS_CONFIG` as the Python side does.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServiceConfig {
    pub type_name: String,
    pub shard: u32,
    pub contest_id: Option<i64>,
    pub log_dir: PathBuf,
    pub rpc_secret: Option<String>,
    pub allow_backdoor: bool,
    pub backdoor_enabled: bool,
    pub executor_count: usize,
}

impl ServiceConfig {
    /// Reads the environment the compose stack supplies: `CMS_CONFIG`, `SERVICE_TYPE`,
    /// `SERVICE_SHARD`, `CONTEST_ID`.
    pub fn from_environment() -> Result<Self> {
        let path = env::var("CMS_CONFIG").map_err(|_| Error::MissingSetting {
            key: "CMS_CONFIG".to_owned(),
        })?;
        let type_name = env::var("SERVICE_TYPE").map_err(|_| Error::MissingSetting {
            key: "SERVICE_TYPE".to_owned(),
        })?;
        let shard = parse_shard(env::var("SERVICE_SHARD").ok())?;
        let contest_id = env::var("CONTEST_ID")
            .ok()
            .and_then(|value| value.parse().ok());
        let mut config = Self::from_file(&PathBuf::from(path), type_name, shard, contest_id)?;
        config.executor_count = executor_count()?;
        Ok(config)
    }

    pub fn from_file(
        path: &std::path::Path,
        type_name: String,
        shard: u32,
        contest_id: Option<i64>,
    ) -> Result<Self> {
        let text = std::fs::read_to_string(path).map_err(|error| Error::UnreadableConfig {
            path: path.display().to_string(),
            detail: error.to_string(),
        })?;
        let document: toml::Value =
            toml::from_str(&text).map_err(|error| Error::MalformedConfig {
                path: path.display().to_string(),
                detail: error.to_string(),
            })?;
        Ok(Self {
            type_name,
            shard,
            contest_id,
            log_dir: global_log_dir(&document)?,
            rpc_secret: secret(&document),
            allow_backdoor: flag(&document, &["rpc", "allow_backdoor"]),
            backdoor_enabled: flag(&document, &["global", "backdoor"]),
            executor_count: 0,
        })
    }

    pub fn log_path(&self, epoch_seconds: u64) -> PathBuf {
        self.log_dir
            .join("cms")
            .join(format!("{epoch_seconds}.log"))
    }
}

fn parse_shard(value: Option<String>) -> Result<u32> {
    match value {
        None => Ok(0),
        Some(text) => text.parse().map_err(|_| Error::MalformedSetting {
            key: "SERVICE_SHARD".to_owned(),
            detail: format!("{text} is not a shard number"),
        }),
    }
}

fn global_log_dir(document: &toml::Value) -> Result<PathBuf> {
    document
        .get("global")
        .and_then(|global| global.get("log_dir"))
        .and_then(toml::Value::as_str)
        .map(PathBuf::from)
        .ok_or_else(|| Error::MissingSetting {
            key: "global.log_dir".to_owned(),
        })
}

fn secret(document: &toml::Value) -> Option<String> {
    document
        .get("rpc")
        .and_then(|rpc| rpc.get("secret"))
        .and_then(toml::Value::as_str)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
}

fn flag(document: &toml::Value, path: &[&str]) -> bool {
    let mut current = document;
    for key in path {
        match current.get(*key) {
            Some(next) => current = next,
            None => return false,
        }
    }
    current.as_bool().unwrap_or(false)
}

fn executor_count() -> Result<usize> {
    match env::var("SERVICE_EXECUTORS") {
        Err(_) => Ok(0),
        Ok(text) => text.parse().map_err(|_| Error::MalformedSetting {
            key: "SERVICE_EXECUTORS".to_owned(),
            detail: format!("{text} is not a count"),
        }),
    }
}
