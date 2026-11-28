//! Every refusal a login or registration surface can answer with.

use serde_json::Value;

/// Status for a refusal that happens before the credential is read.
pub const LOCKED_STATUS: u16 = 429;
/// Reason for a lockout refusal.
pub const LOCKED_REASON: &str = "locked_out";
/// Reason for a failed credential.
pub const CREDENTIALS_REASON: &str = "credentials";
/// Reason for a failed challenge.
pub const CHALLENGE_REASON: &str = "captcha_failed";
/// Reason for an unreachable challenge provider.
pub const UNAVAILABLE_REASON: &str = "captcha_unavailable";

/// Message for a lockout refusal.
pub const LOCKED_MESSAGE: &str =
    "Account or IP address locked out after too many failed attempts. Retry later.";
/// Message for a failed credential.
pub const CREDENTIALS_MESSAGE: &str = "Login failed";
/// Message for a failed challenge.
pub const CHALLENGE_MESSAGE: &str = "The login challenge could not be verified. Retry.";
/// Message for an unreachable challenge provider.
pub const UNAVAILABLE_MESSAGE: &str = "The login challenge service is unreachable. Retry later.";

/// Why an attempt was let through or refused.
#[non_exhaustive]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum CaptchaOutcome {
    /// The challenge was answered or was not demanded.
    Allowed,
    /// The provider rejected the challenge.
    ChallengeFailed,
    /// The provider could not be reached.
    ProviderUnreachable,
    /// A future outcome, visible only to this crate's tests.
    #[cfg(test)]
    FutureOutcome,
}

impl CaptchaOutcome {
    /// The challenge was answered or was not demanded.
    pub const ALLOWED: Self = Self::Allowed;
    /// The provider rejected the challenge.
    pub const CHALLENGE_FAILED: Self = Self::ChallengeFailed;
    /// The provider could not be reached.
    pub const PROVIDER_UNREACHABLE: Self = Self::ProviderUnreachable;
}

/// One refusal as a client reads it.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct LoginRefusal {
    /// The reason a client branches on.
    pub reason: &'static str,
    /// The message shown to the client.
    pub message: &'static str,
    /// The HTTP status of the refusal.
    pub status: u16,
    /// Seconds to wait before retrying, when one was measured.
    pub retry_after: Option<u64>,
}

impl LoginRefusal {
    /// Return the JSON body every API surface answers this refusal with.
    pub fn body(self) -> Value {
        let mut payload = serde_json::json!({
            "error": self.message,
            "reason": self.reason,
        });
        if let Some(seconds) = self.retry_after {
            payload["retry_after_seconds"] = Value::from(seconds);
        }
        payload
    }

    fn with_status(self, status: u16) -> Self {
        Self { status, ..self }
    }
}

/// The refusal for a wrong password.
pub const CREDENTIALS: LoginRefusal = LoginRefusal {
    reason: CREDENTIALS_REASON,
    message: CREDENTIALS_MESSAGE,
    status: 403,
    retry_after: None,
};

/// The refusal for a challenge the provider rejected.
pub const CHALLENGE_FAILED: LoginRefusal = LoginRefusal {
    reason: CHALLENGE_REASON,
    message: CHALLENGE_MESSAGE,
    status: 403,
    retry_after: None,
};

/// The refusal for an unreachable challenge provider.
pub const UNAVAILABLE: LoginRefusal = LoginRefusal {
    reason: UNAVAILABLE_REASON,
    message: UNAVAILABLE_MESSAGE,
    status: 503,
    retry_after: None,
};

/// Return the refusal for an outcome, or none when it was allowed.
pub fn refusal_for_outcome(outcome: CaptchaOutcome) -> Option<LoginRefusal> {
    if outcome == CaptchaOutcome::ALLOWED {
        None
    } else if outcome == CaptchaOutcome::CHALLENGE_FAILED {
        Some(CHALLENGE_FAILED)
    } else {
        Some(UNAVAILABLE)
    }
}

/// Return the refusal the registration form answers an outcome with.
pub fn registration_refusal(outcome: CaptchaOutcome) -> Option<LoginRefusal> {
    refusal_for_outcome(outcome).map(|refusal| {
        if refusal.status == UNAVAILABLE.status {
            refusal
        } else {
            refusal.with_status(LOCKED_STATUS)
        }
    })
}

/// Return the lockout refusal, stating the wait the counters measured.
pub fn locked_refusal(retry_after: f64) -> LoginRefusal {
    let seconds = if retry_after > 0.0 {
        retry_after as u64
    } else {
        crate::FAILURE_WINDOW
    };
    LoginRefusal {
        reason: LOCKED_REASON,
        message: LOCKED_MESSAGE,
        status: LOCKED_STATUS,
        retry_after: Some(seconds),
    }
}

#[cfg(test)]
mod tests {
    use super::{refusal_for_outcome, CaptchaOutcome, UNAVAILABLE};

    #[test]
    fn an_outcome_added_in_the_future_fails_closed() {
        assert_eq!(
            refusal_for_outcome(CaptchaOutcome::FutureOutcome),
            Some(UNAVAILABLE)
        );
    }
}
