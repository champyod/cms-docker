use std::fmt;
use std::str::FromStr;

use crate::config::ServiceKind;
use crate::error::{Error, Result};

/// Which service and which shard of it, as the RPC layer names it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ServiceCoordinates {
    pub kind: ServiceKind,
    pub shard: u32,
}

impl ServiceCoordinates {
    pub fn new(kind: ServiceKind, shard: u32) -> Self {
        Self { kind, shard }
    }
}

impl fmt::Display for ServiceCoordinates {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}:{}", self.kind.type_name(), self.shard)
    }
}

impl FromStr for ServiceCoordinates {
    type Err = Error;

    fn from_str(text: &str) -> Result<Self> {
        let malformed = || Error::MalformedCoordinates {
            input: text.to_owned(),
        };
        let (type_name, shard_text) = text.split_once(':').ok_or_else(malformed)?;
        let kind = ServiceKind::from_type_name(type_name)?;
        let shard = shard_text.parse::<u32>().map_err(|_| malformed())?;
        Ok(Self { kind, shard })
    }
}

#[cfg(test)]
mod tests {
    use super::ServiceCoordinates;
    use crate::config::ServiceKind;

    #[test]
    fn coordinates_round_trip_through_text() {
        let coordinates = ServiceCoordinates::new(ServiceKind::Log, 2);
        assert_eq!(coordinates.to_string(), "LogService:2");
        assert_eq!(
            "LogService:2".parse::<ServiceCoordinates>(),
            Ok(coordinates)
        );
    }

    #[test]
    fn a_missing_shard_is_refused() {
        assert!("LogService".parse::<ServiceCoordinates>().is_err());
    }

    #[test]
    fn a_non_numeric_shard_is_refused() {
        assert!("LogService:two".parse::<ServiceCoordinates>().is_err());
    }

    #[test]
    fn an_unknown_service_is_refused() {
        assert!("BogusService:0".parse::<ServiceCoordinates>().is_err());
    }
}
