use std::fmt;

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    UnknownService { type_name: String },
    MalformedCoordinates { input: String },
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
}
