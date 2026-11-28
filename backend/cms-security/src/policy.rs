//! Request facts, attempt entries and the constants shared by both surfaces.

use serde::Serialize;
use std::net::{IpAddr, Ipv6Addr};

/// Seconds a failure is counted before its window lapses.
pub const FAILURE_WINDOW: u64 = 15 * 60;
/// Ceiling on the number of counted buckets.
pub const MAX_BUCKETS: usize = 1000;
/// Longest user-agent retained in one attempt entry.
pub const MAX_UA_LENGTH: usize = 512;
/// Newest attempts kept in one list.
pub const ATTEMPT_LIMIT: usize = 50;
/// Namespace of the counter keys.
pub const COUNTER_NAMESPACE: &str = "cms:login:";
/// Namespace of the attempt lists, outside the counter scan.
pub const ATTEMPTS_NAMESPACE: &str = "cms:login-attempts:";

/// The request facts one failure records beyond the account and address.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LoginAttemptContext {
    /// The surface that saw the request.
    pub surface_key: String,
    /// The path the request was sent to.
    pub path: String,
    /// The user-agent header, when the request carried one.
    pub ua: Option<String>,
}

impl LoginAttemptContext {
    /// Build the context from its three recorded facts.
    pub fn new(
        surface_key: impl Into<String>,
        path: impl Into<String>,
        ua: Option<String>,
    ) -> Self {
        Self {
            surface_key: surface_key.into(),
            path: path.into(),
            ua,
        }
    }
}

/// The one crossing of the lockout threshold that a failure produced.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FailureReport {
    /// The account that was refused.
    pub username: String,
    /// The address that was refused.
    pub ip: String,
    /// Seconds until the crossing lapses.
    pub window_seconds: u64,
    /// Whether this failure crossed the threshold.
    pub crossed_threshold: bool,
}

#[derive(Serialize)]
struct AttemptEntry<'a> {
    at: i64,
    ip: &'a str,
    #[serde(rename = "surfaceKey")]
    surface_key: &'a str,
    path: &'a str,
    ua: Option<&'a str>,
}

/// Serialise one attempt in the shape the panel reads.
pub fn attempt_entry(ip: &str, context: &LoginAttemptContext, now_ms: i64) -> String {
    let ua = context.ua.as_deref().map(truncate_ua);
    let entry = AttemptEntry {
        at: now_ms,
        ip,
        surface_key: &context.surface_key,
        path: &context.path,
        ua: ua.as_deref(),
    };
    serde_json::to_string(&entry).expect("string fields always serialize")
}

fn truncate_ua(value: &str) -> String {
    value.chars().take(MAX_UA_LENGTH).collect()
}

/// Return whether an address is loopback, so only its account bucket counts.
pub fn is_loopback(ip: &str) -> bool {
    let Some((address, scope)) = ip.split_once('%') else {
        return match ip.parse::<IpAddr>() {
            Ok(IpAddr::V4(address)) => address.is_loopback(),
            Ok(IpAddr::V6(address)) => ipv6_loopback(address),
            Err(_) => false,
        };
    };
    if scope.is_empty() || scope.contains('%') || !address.contains(':') {
        return false;
    }
    address.parse::<Ipv6Addr>().is_ok_and(ipv6_loopback)
}

fn ipv6_loopback(address: Ipv6Addr) -> bool {
    address.is_loopback()
}

#[cfg(test)]
mod tests {
    //! Corpus printed by the production image's real `is_loopback` method.
    //! Version evidence and the 3.12 versus 3.14 adjudication live in PLAN.md.

    use super::{attempt_entry, is_loopback, LoginAttemptContext};

    const PRODUCTION_CORPUS: &[(&str, bool)] = &[
        (":::1", false),
        ("0:0:0:0:0:0:00:1", true),
        ("::1%lo", true),
        ("::1%", false),
        ("::1%lo%extra", false),
        ("::ffff:127.0.0.1", false),
        ("::ffff:7f00:1", false),
        ("64:ff9b::127.0.0.1", false),
        ("::127.0.0.1", false),
        ("127.1", false),
        ("127.000.0.1", false),
        ("127.0.0.1", true),
        ("127.255.255.255", true),
        ("192.0.2.10", false),
        ("::1", true),
        ("0:0:0:0:0:0:0:1", true),
        ("::1%eth0", true),
        ("::1%1", true),
        ("::ffff:0:1", false),
        ("::ffff:7f00:2", false),
        ("::ffff:0:127.0.0.1", false),
        ("::ffff:192.0.2.10", false),
        ("2001:db8::1", false),
        ("fe80::1%eth0", false),
        ("fe80::1", false),
        ("", false),
        ("not-an-ip", false),
        ("256.1.1.1", false),
        ("127.0.0.1 ", false),
        ("0x7f.0.0.1", false),
        ("127.0.0.01", false),
        ("::ffff:127.1", false),
        ("[::1]", false),
        ("::1%lo%", false),
        ("%lo", false),
        ("::ffff:127.0.0.1%lo", false),
        ("0:0:0:0:0:ffff:7f00:1", false),
        ("::01", true),
        ("::001", true),
        ("::0001", true),
        ("fe80::1%lo", false),
        ("127.0.0.2", true),
        ("0.0.0.0", false),
    ];

    #[test]
    fn every_production_corpus_value_is_classified_identically() {
        for (address, expected) in PRODUCTION_CORPUS {
            assert_eq!(is_loopback(address), *expected, "address {address:?}");
        }
    }

    #[test]
    fn an_invalid_address_does_not_skip_the_ip_bucket() {
        assert!(!is_loopback(":::1"));
        assert!(!is_loopback("::1%"));
        assert!(!is_loopback("::1%lo%extra"));
    }

    #[test]
    fn attempt_entries_keep_the_panel_key_order() {
        let entry = attempt_entry("ip", &LoginAttemptContext::new("s", "p", None), 7);
        assert_eq!(
            entry,
            "{\"at\":7,\"ip\":\"ip\",\"surfaceKey\":\"s\",\"path\":\"p\",\"ua\":null}"
        );
    }
}
