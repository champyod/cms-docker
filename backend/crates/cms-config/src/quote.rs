//! The `.env` spelling of a value. A bare value with a space runs its tail as a command and drops
//! the variable, so quoting is part of the answer and not a formatting preference.

const BARE: &str = "._/:@%+,-";

pub fn env_quote(value: &str) -> String {
    if value.is_empty() {
        return String::new();
    }
    if is_bare_safe(value) {
        return value.to_string();
    }
    if !value.contains('\'') && !value.ends_with('\\') {
        return format!("'{value}'");
    }
    double_quote(value)
}

fn is_bare_safe(value: &str) -> bool {
    value
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || BARE.contains(c))
}

fn double_quote(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for ch in value.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '$' => out.push_str("\\$"),
            '`' => out.push_str("\\`"),
            other => out.push(other),
        }
    }
    out.push('"');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_empty_value_stays_empty() {
        assert_eq!(env_quote(""), "");
    }

    #[test]
    fn a_hostname_is_bare() {
        assert_eq!(env_quote("ranking.cms.local"), "ranking.cms.local");
        assert_eq!(env_quote("100M"), "100M");
        assert_eq!(
            env_quote("postgresql://cmsuser:@localhost:5432/cmsdb"),
            "postgresql://cmsuser:@localhost:5432/cmsdb"
        );
    }

    #[test]
    fn a_space_forces_single_quotes() {
        assert_eq!(env_quote("a b"), "'a b'");
    }

    #[test]
    fn an_apostrophe_falls_through_to_double_quotes() {
        assert_eq!(env_quote("it's"), "\"it's\"");
    }

    #[test]
    fn a_trailing_backslash_falls_through_to_double_quotes() {
        assert_eq!(env_quote("a\\"), "\"a\\\\\"");
    }

    #[test]
    fn a_value_with_a_dollar_is_single_quoted() {
        assert_eq!(env_quote("cost$5"), "'cost$5'");
    }
}
