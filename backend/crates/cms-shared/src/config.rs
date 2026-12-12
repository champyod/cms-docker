use crate::error::{Error, Result};

/// The service identities the stack runs, spelled as the compose `SERVICE_TYPE` values.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ServiceKind {
    Log,
    Resource,
    Scoring,
    Checker,
    Evaluation,
    Proxy,
    ContestWeb,
    Worker,
}

impl ServiceKind {
    pub const ALL: [Self; 8] = [
        Self::Log,
        Self::Resource,
        Self::Scoring,
        Self::Checker,
        Self::Evaluation,
        Self::Proxy,
        Self::ContestWeb,
        Self::Worker,
    ];

    pub fn type_name(self) -> &'static str {
        match self {
            Self::Log => "LogService",
            Self::Resource => "ResourceService",
            Self::Scoring => "ScoringService",
            Self::Checker => "Checker",
            Self::Evaluation => "EvaluationService",
            Self::Proxy => "ProxyService",
            Self::ContestWeb => "ContestWebServer",
            Self::Worker => "Worker",
        }
    }

    /// Reads the compose spelling; an unknown name is refused, never defaulted.
    pub fn from_type_name(type_name: &str) -> Result<Self> {
        Self::ALL
            .iter()
            .copied()
            .find(|kind| kind.type_name() == type_name)
            .ok_or_else(|| Error::UnknownService {
                type_name: type_name.to_owned(),
            })
    }
}

#[cfg(test)]
mod tests {
    use super::ServiceKind;

    #[test]
    fn every_service_reads_back_from_its_own_spelling() {
        for kind in ServiceKind::ALL {
            let parsed = ServiceKind::from_type_name(kind.type_name());
            assert_eq!(parsed, Ok(kind));
        }
    }

    #[test]
    fn an_unknown_spelling_is_refused() {
        assert!(ServiceKind::from_type_name("BogusService").is_err());
        assert!(ServiceKind::from_type_name("").is_err());
    }
}
