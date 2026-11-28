//! Request facts, attempt entries and the constants shared by both surfaces.

use serde::Serialize;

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
    ipv4_loopback(ip) || ipv6_loopback(ip)
}

fn ipv4_loopback(ip: &str) -> bool {
    let octets: Vec<&str> = ip.split('.').collect();
    if octets.len() != 4 || octets[0] != "127" {
        return false;
    }
    octets.iter().all(|part| valid_octet(part))
}

fn valid_octet(part: &str) -> bool {
    if part.len() > 1 && part.starts_with('0') {
        return false;
    }
    part.parse::<u8>().is_ok()
}

fn ipv6_loopback(ip: &str) -> bool {
    if ip.contains('.') || ip.contains('%') {
        return false;
    }
    let groups = match ip.split_once("::") {
        Some((left, right)) if !right.contains("::") => expand_groups(left, right),
        Some(_) => return false,
        None => ip.split(':').collect(),
    };
    groups.len() == 8
        && groups[..7].iter().all(|group| group_is_zero(group))
        && groups[7].parse::<u16>() == Ok(1)
}

fn expand_groups<'a>(left: &'a str, right: &'a str) -> Vec<&'a str> {
    let left: Vec<&str> = left.split(':').filter(|part| !part.is_empty()).collect();
    let right: Vec<&str> = right.split(':').filter(|part| !part.is_empty()).collect();
    let mut groups = left;
    let missing = 8usize.saturating_sub(groups.len() + right.len());
    groups.extend(std::iter::repeat_n("0", missing));
    groups.extend(right);
    groups
}

fn group_is_zero(group: &str) -> bool {
    group.eq_ignore_ascii_case("0") || group.eq_ignore_ascii_case("0000")
}

#[cfg(test)]
mod tests {
    use super::{attempt_entry, is_loopback, LoginAttemptContext};

    #[test]
    fn a_compressed_and_a_full_loopback_address_both_skip_the_ip_bucket() {
        assert!(is_loopback("::1"));
        assert!(is_loopback("0:0:0:0:0:0:0:1"));
    }

    #[test]
    fn an_ipv4_mapped_loopback_is_not_a_loopback() {
        assert!(!is_loopback("::ffff:127.0.0.1"));
    }

    #[test]
    fn a_leading_zero_octet_is_malformed() {
        assert!(!is_loopback("127.000.0.1"));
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
