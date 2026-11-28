//! The proxy listener: environment in, one gated host and one sweeper out.

use std::env;
use std::env::VarError;
use std::process::ExitCode;
use std::sync::Arc;

use cms_db::ContestOverride;
use cms_proxy::{DaemonError, DatabaseBackend, ProxyDaemon, ProxyService};

const DATABASE_URL: &str = "DATABASE_URL";
const PORT: &str = "PROXY_SERVICE_PORT";
const SHARD: &str = "PROXY_SERVICE_SHARD";
const SECRET: &str = "RPC_SECRET";
const ROLE: &str = "ProxyService";
const BIND_HOST: &str = "0.0.0.0";
const DEFAULT_PORT: u16 = 28600;
const DEFAULT_SHARD: i32 = 0;

type Lookup = dyn Fn(&'static str) -> Result<Option<String>, VarError>;

struct Settings {
    url: String,
    port: u16,
    shard: i32,
    secret: Option<String>,
}

fn main() -> ExitCode {
    match run() {
        Ok(code) => code,
        Err(error) => {
            eprintln!("cms-proxy: {error}");
            ExitCode::FAILURE
        }
    }
}

/// Binds the configured address, announces first, and reports the stop's exit.
fn run() -> Result<ExitCode, StartError> {
    let settings = settings(&from_env)?;
    let backend = DatabaseBackend::new(
        &settings.url,
        ROLE,
        settings.shard,
        ContestOverride::Registry,
    )
    .map_err(|error| StartError::Service(error.to_string()))?;
    let service = ProxyService::new(Arc::new(backend));
    let daemon = ProxyDaemon::bind(
        (BIND_HOST, settings.port),
        service,
        settings.secret.as_deref(),
    )?;
    let address = daemon.local_addr()?;
    let outcome = daemon.run(|| println!("cms-proxy listening on {address}"))?;
    Ok(if outcome.is_fatal() {
        ExitCode::FAILURE
    } else {
        ExitCode::SUCCESS
    })
}

/// Reads the four variables, refusing a bad required value by variable name.
fn settings(lookup: &Lookup) -> Result<Settings, SettingsError> {
    let url = required(lookup, DATABASE_URL)?;
    let port = number(lookup, PORT, DEFAULT_PORT)?;
    let shard = number(lookup, SHARD, DEFAULT_SHARD)?;
    let secret = match lookup(SECRET) {
        Ok(Some(value)) if !value.trim().is_empty() => Some(value),
        _ => None,
    };
    Ok(Settings {
        url,
        port,
        shard,
        secret,
    })
}

fn from_env(name: &'static str) -> Result<Option<String>, VarError> {
    match env::var(name) {
        Ok(value) => Ok(Some(value)),
        Err(VarError::NotPresent) => Ok(None),
        Err(error) => Err(error),
    }
}

fn value(lookup: &Lookup, name: &'static str) -> Result<Option<String>, SettingsError> {
    lookup(name).map_err(|_| SettingsError::Invalid(name))
}

fn required(lookup: &Lookup, name: &'static str) -> Result<String, SettingsError> {
    match value(lookup, name)? {
        Some(text) if !text.trim().is_empty() => Ok(text),
        _ => Err(SettingsError::Invalid(name)),
    }
}

fn number<T: std::str::FromStr>(
    lookup: &Lookup,
    name: &'static str,
    default: T,
) -> Result<T, SettingsError> {
    match value(lookup, name)? {
        None => Ok(default),
        Some(text) => text
            .trim()
            .parse()
            .map_err(|_| SettingsError::Invalid(name)),
    }
}

/// Why the process refused to start, named for the operator to fix.
#[derive(Debug, thiserror::Error)]
enum SettingsError {
    /// A variable is absent, blank, not UTF-8 or malformed.
    #[error("{0} is unset, blank, not UTF-8 or malformed; refusing to start")]
    Invalid(&'static str),
}

/// Why the process could not build a backend, bind or run its host.
#[derive(Debug, thiserror::Error)]
enum StartError {
    /// An environment value could not be used.
    #[error("{0}")]
    Settings(SettingsError),
    /// The database port refused the URL or the runtime.
    #[error("the proxy service could not start: {0}")]
    Service(String),
    /// The daemon could not bind, serve or join its sweeper.
    #[error("{0}")]
    Daemon(DaemonError),
}

impl From<SettingsError> for StartError {
    fn from(error: SettingsError) -> Self {
        Self::Settings(error)
    }
}

impl From<DaemonError> for StartError {
    fn from(error: DaemonError) -> Self {
        Self::Daemon(error)
    }
}

#[cfg(test)]
mod tests {
    use super::{
        number, required, settings, DATABASE_URL, DEFAULT_PORT, DEFAULT_SHARD, PORT, SHARD,
    };
    use std::env::VarError;
    use std::ffi::OsString;

    fn with_url<'a>(
        name: &'static str,
        value: &'a str,
    ) -> impl Fn(&'static str) -> Result<Option<String>, VarError> + 'a {
        move |requested| {
            let text = if requested == DATABASE_URL {
                "postgres://user:secret@db.example.invalid:5432/cmsdb_test"
            } else if requested == name {
                value
            } else {
                return Ok(None);
            };
            Ok(Some(text.to_owned()))
        }
    }

    #[test]
    fn missing_database_url_is_refused_by_name() {
        let lookup = |_name: &'static str| Ok::<_, VarError>(None);
        let error = match settings(&lookup) {
            Err(error) => error,
            Ok(_) => panic!("an absent URL was accepted"),
        };
        assert!(error.to_string().contains(DATABASE_URL), "{error}");
    }

    #[test]
    fn blank_database_url_is_refused_by_name() {
        let error =
            required(&with_url("BLANK_URL", ""), "BLANK_URL").expect_err("a blank required value");
        assert!(error.to_string().contains("BLANK_URL"), "{error}");
    }

    #[test]
    fn non_utf8_database_url_is_refused_by_name() {
        let lookup = |name: &'static str| {
            if name == DATABASE_URL {
                Err(VarError::NotUnicode(OsString::from("bad")))
            } else {
                Ok(None)
            }
        };
        let error = match settings(&lookup) {
            Err(error) => error,
            Ok(_) => panic!("a non-UTF-8 URL was accepted"),
        };
        assert!(error.to_string().contains(DATABASE_URL), "{error}");
    }

    #[test]
    fn malformed_port_and_shard_are_refused_by_name() {
        let port = number(&with_url(PORT, "not-a-port"), PORT, DEFAULT_PORT)
            .expect_err("a malformed port");
        assert!(port.to_string().contains(PORT), "{port}");
        let shard =
            number(&with_url(SHARD, "nope"), SHARD, DEFAULT_SHARD).expect_err("a malformed shard");
        assert!(shard.to_string().contains(SHARD), "{shard}");
    }

    #[test]
    fn unset_port_and_shard_use_the_documented_defaults() {
        let lookup = |_name: &'static str| Ok::<_, VarError>(None);
        assert_eq!(
            number(&lookup, PORT, DEFAULT_PORT).expect("port default"),
            28600
        );
        assert_eq!(
            number(&lookup, SHARD, DEFAULT_SHARD).expect("shard default"),
            0
        );
    }
}
