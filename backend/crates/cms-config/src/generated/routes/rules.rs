//! The checks `scripts/__domain_routes.sh` refuses on before it renders anything. It runs in the
//! shell that drives the build, because a refusal inside a command substitution would end only the
//! subshell and the file it refused would be emitted anyway.

use super::Row;

/// `_route_normalize_path`: an empty value is a route that is off, not an error. Anything else must
/// render as the location it claims to be — a path nginx reads from a different place than the
/// operator meant silently shadows the route that was meant to answer there.
pub(super) fn normalize(path_var: &str, value: &str) -> Result<String, String> {
    if value.is_empty() {
        return Ok(String::new());
    }
    // The reference names the primary row as the vhost in every one of these refusals.
    if !value.starts_with('/') {
        return Err(format!(
            "{path_var}='{value}' on the primary vhost must start with '/'"
        ));
    }
    if value.contains("//") {
        return Err(format!(
            "{path_var}='{value}' on the primary vhost has an empty path segment"
        ));
    }
    let trimmed = value.strip_suffix('/').unwrap_or(value);
    Ok(if trimmed.is_empty() {
        "/".to_string()
    } else {
        trimmed.to_string()
    })
}

/// A configured route whose port is not a number renders `server :;`, which nginx rejects as a file
/// — taking every working vhost down with it.
pub(super) fn assert_port(row: &Row, port: &str) -> Result<(), String> {
    if !port.is_empty() && port.chars().all(|c| c.is_ascii_digit()) {
        return Ok(());
    }
    Err(format!(
        "{}='{port}' is not a port number for the {} route",
        row.port_var, row.label
    ))
}

/// A duplicate path inside one vhost is not an error nginx reports: the second block wins and the
/// service the first one served stops answering.
pub(super) fn assert_unused(path: &str, path_var: &str, seen: &[String]) -> Result<(), String> {
    if path.is_empty() || !seen.iter().any(|earlier| earlier == path) {
        return Ok(());
    }
    Err(format!(
        "{path_var}='{path}' duplicates a route already on the primary vhost — nginx would shadow one of them"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_root_stays_a_single_segment_and_a_trailing_slash_is_dropped() {
        assert_eq!(
            normalize("RANKING_ROUTE_PATH", "/ranking/").unwrap(),
            "/ranking"
        );
        assert_eq!(normalize("CONTEST_ROUTE_PATH", "/").unwrap(), "/");
        assert_eq!(normalize("OJ_ROUTE_PATH", "").unwrap(), "");
    }

    #[test]
    fn a_path_that_does_not_start_at_the_root_is_refused_by_name() {
        let err = normalize("ADMIN_ROUTE_PATH", "admin").unwrap_err();
        assert!(err.starts_with("ADMIN_ROUTE_PATH='admin'"), "{err}");
    }

    #[test]
    fn an_empty_segment_is_refused() {
        let err = normalize("ADMIN_ROUTE_PATH", "/a//b").unwrap_err();
        assert!(err.contains("empty path segment"), "{err}");
    }

    #[test]
    fn a_duplicate_path_in_one_vhost_is_refused() {
        let seen = vec!["/admin".to_string()];
        assert!(assert_unused("/admin", "ADMIN_ROUTE_PATH", &seen).is_err());
        assert!(assert_unused("/classic", "ADMIN_CLASSIC_ROUTE_PATH", &seen).is_ok());
    }

    #[test]
    fn a_non_numeric_port_is_refused_by_name() {
        let row = Row::new(
            "admin",
            "ADMIN_DOMAIN",
            "ADMIN_ROUTE_PATH",
            "ADMIN_NEXT_LISTEN_PORT",
            "",
        );
        assert!(assert_port(&row, "3000").is_ok());
        let err = assert_port(&row, "abc").unwrap_err();
        assert!(err.starts_with("ADMIN_NEXT_LISTEN_PORT='abc'"), "{err}");
    }
}
