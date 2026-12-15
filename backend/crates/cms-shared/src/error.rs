use std::fmt;

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    UnknownService { type_name: String },
    MalformedCoordinates { input: String },
    MissingSetting { key: String },
    MalformedSetting { key: String, detail: String },
    UnreadableConfig { path: String, detail: String },
    MalformedConfig { path: String, detail: String },
}

impl fmt::Display for Error {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnknownService { type_name } => {
                write!(formatter, "unknown service type {type_name}")
            }
            Self::MalformedCoordinates { input } => {
                write!(formatter, "malformed service coordinates {input}")
            }
            Self::MissingSetting { key } => write!(formatter, "missing setting {key}"),
            Self::MalformedSetting { key, detail } => {
                write!(formatter, "setting {key} is invalid: {detail}")
            }
            Self::UnreadableConfig { path, detail } => {
                write!(formatter, "cannot read config {path}: {detail}")
            }
            Self::MalformedConfig { path, detail } => {
                write!(formatter, "config {path} is not valid TOML: {detail}")
            }
        }
    }
}

impl std::error::Error for Error {}

pub type Result<T> = std::result::Result<T, Error>;

#[cfg(test)]
mod tests {
    use super::Error;

    #[test]
    fn unknown_service_reports_the_name_it_refused() {
        let error = Error::UnknownService {
            type_name: "NopeService".to_owned(),
        };
        assert_eq!(error.to_string(), "unknown service type NopeService");
    }

    #[test]
    fn malformed_coordinates_report_the_input() {
        let error = Error::MalformedCoordinates {
            input: "LogService".to_owned(),
        };
        assert_eq!(
            error.to_string(),
            "malformed service coordinates LogService"
        );
    }

    #[test]
    fn a_missing_setting_names_the_key() {
        let error = Error::MissingSetting {
            key: "CMS_CONFIG".to_owned(),
        };
        assert_eq!(error.to_string(), "missing setting CMS_CONFIG");
    }

    #[test]
    fn a_malformed_setting_names_the_key_and_the_reason() {
        let error = Error::MalformedSetting {
            key: "SERVICE_SHARD".to_owned(),
            detail: "x is not a shard number".to_owned(),
        };
        assert_eq!(
            error.to_string(),
            "setting SERVICE_SHARD is invalid: x is not a shard number"
        );
    }
}
