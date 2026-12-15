//! What `__secrets-rotate.sh --audit` reads as weak: the literal defaults and the placeholder
//! families, and the rules `__ranking_credentials.sh check` applies to the ranking pair.

pub const USAGE: &str = include_str!("../secrets-usage.txt");

const DEFAULT_SECRETS: [&str; 5] = [
    "cmspassword",
    "usern4me",
    "passw0rd",
    "8e045a51e4b102ea803c06f92841a1fb",
    "DEFAULT_SECRET_KEY",
];

/// `is_weak_secret`: empty, a known default, or one of the four placeholder families.
pub fn is_weak_secret(value: &str) -> bool {
    value.is_empty()
        || DEFAULT_SECRETS.contains(&value)
        || value.starts_with("CHANGE_ME")
        || value.starts_with("YOUR_")
        || value.contains("PASSWORD_HERE")
        || value.contains("GENERATE_WITH")
}

/// `is_default_htpasswd`: a missing or empty file, or one that still admits `admin:admin`.
pub fn is_default_htpasswd(content: Option<&str>) -> bool {
    match content {
        None => true,
        Some(text) => text.is_empty() || text.contains("admin:admin"),
    }
}

pub const MIN_PASSWORD_LENGTH: usize = 12;

/// `is_usable_password`: non-empty, at least the renderer's floor long, not the username itself, and
/// none of the placeholder families the renderer refuses.
pub fn is_usable_password(value: &str, user: &str) -> bool {
    if value.is_empty() || value.chars().count() < MIN_PASSWORD_LENGTH || value == user {
        return false;
    }
    if value.starts_with("CHANGE_ME") || value.starts_with("YOUR_") {
        return false;
    }
    const CONTAINS: [&str; 4] = ["PASSWORD_HERE", "GENERATE_WITH", "changeme", "placeholder"];
    !CONTAINS.iter().any(|family| value.contains(family))
}

/// `check` (no `--template`): exit 0 usable password, 1 empty or placeholder, 2 missing file.
pub fn ranking_check(file: Option<&str>) -> u8 {
    let Some(text) = file else {
        return 2;
    };
    let user = toml_string(text, "username");
    let pass = toml_string(text, "password");
    if is_usable_password(&pass, &user) {
        0
    } else {
        1
    }
}

/// `check --template`: exit 0 only when the file ships neither key with a value.
pub fn ranking_template_clean(file: Option<&str>) -> bool {
    let Some(text) = file else {
        return false;
    };
    toml_string(text, "username").is_empty() && toml_string(text, "password").is_empty()
}

/// The value of a top-level `key = "..."` line, first match only, `\"` unescaped as the renderer's
/// sed does.
fn toml_string(text: &str, key: &str) -> String {
    text.lines()
        .find_map(|line| quoted_value(line.trim_start(), key))
        .unwrap_or_default()
}

fn quoted_value(line: &str, key: &str) -> Option<String> {
    let rest = line
        .strip_prefix(key)?
        .trim_start()
        .strip_prefix('=')?
        .trim_start();
    let body = rest.strip_prefix('"')?;
    let end = body.find('"')?;
    Some(body[..end].replace("\\\"", "\""))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_weak_rule_matches_the_scripts_defaults_and_families() {
        assert!(is_weak_secret(""));
        assert!(is_weak_secret("cmspassword"));
        assert!(is_weak_secret("DEFAULT_SECRET_KEY"));
        assert!(is_weak_secret("CHANGE_ME_now"));
        assert!(is_weak_secret("YOUR_THING"));
        assert!(is_weak_secret("xPASSWORD_HEREx"));
        assert!(is_weak_secret("GENERATE_WITH_openssl"));
        assert!(!is_weak_secret("8e045a51e4b102ea803c06f92841a1fb0"));
        assert!(!is_weak_secret("admin"));
    }

    #[test]
    fn the_ranking_pair_rules_match_the_renderer() {
        let usable = "username = \"grader\"\npassword = \"Rt7-areYouSerious-2026\"\n";
        assert_eq!(ranking_check(Some(usable)), 0);
        assert_eq!(ranking_check(Some("password = \"short\"\n")), 1);
        assert_eq!(ranking_check(None), 2);
        assert!(ranking_template_clean(Some(
            "username = \"\"\npassword = \"\"\n"
        )));
        assert!(!ranking_template_clean(Some("password = \"x\"\n")));
        assert!(!is_usable_password("grader", "grader"));
        assert!(!is_usable_password("Rt7-areYouchangemeX", "u"));
    }

    #[test]
    fn an_htpasswd_is_default_when_missing_empty_or_still_admin_admin() {
        assert!(is_default_htpasswd(None));
        assert!(is_default_htpasswd(Some("")));
        assert!(is_default_htpasswd(Some("admin:admin\n")));
        assert!(!is_default_htpasswd(Some("admin:$apr1$abc\n")));
    }
}
