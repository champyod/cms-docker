//! `scripts/__lib/worker_secrets.sh`'s `build_secrets_fragment .env`, in Rust: the shared keys that
//! are present in the tree's `.env`, as `KEY="value"` lines with `\` and `"` escaped for the remote
//! python merge the ssh command runs.

/// The keys a worker box shares with main (`SHARED_WORKER_SECRETS`), in the lib's order.
pub const SHARED_WORKER_SECRETS: [&str; 5] = [
    "POSTGRES_PASSWORD",
    "POSTGRES_BACKUP_PASSWORD",
    "AUTH_SECRET",
    "SECRET_KEY",
    "CMS_SECRET_KEY",
];

/// `build_secrets_fragment "$1"`: the first `KEY=value` line of each shared key, its value trimmed
/// of spaces/tabs/CR and a surrounding `"…"` pair removed, empty values skipped, and the value's
/// `\` and `"` escaped (`sed 's/\\/\\\\\\\\/g; s/"/\\\\"/g'`).
pub fn build_secrets_fragment(env_text: &str) -> String {
    let mut out = String::new();
    for key in SHARED_WORKER_SECRETS {
        let Some(value) = env_value(env_text, key) else {
            continue;
        };
        if value.is_empty() {
            continue;
        }
        let escaped = value.replace('\\', "\\\\").replace('"', "\\\"");
        out.push_str(&format!("{key}=\"{escaped}\"\n"));
    }
    out
}

/// `awk -F= -v k="$key" '$1==k { … print v; exit }'` then the `\"*\"` unquote: the first line whose
/// text before its first `=` is exactly the key, its value trimmed of spaces/tabs/CR at both ends,
/// and one surrounding pair of double quotes removed.
fn env_value(text: &str, key: &str) -> Option<String> {
    let line = text
        .lines()
        .find(|line| line.split_once('=').is_some_and(|(name, _)| name == key))?;
    let raw = line.split_once('=').map_or("", |(_, value)| value);
    let trimmed = raw.trim_matches(|c| c == ' ' || c == '\t' || c == '\r');
    let value = trimmed
        .strip_prefix('"')
        .and_then(|rest| rest.strip_suffix('"'))
        .unwrap_or(trimmed);
    Some(value.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_fragment_holds_the_present_shared_keys_in_order_and_skips_the_empty_ones() {
        let env = "POSTGRES_PASSWORD=\"pa ss\"\nAUTH_SECRET=auth\nPOSTGRES_BACKUP_PASSWORD=\nSECRET_KEY=qu\"ote\nUNRELATED=x\n";
        assert_eq!(
            build_secrets_fragment(env),
            "POSTGRES_PASSWORD=\"pa ss\"\nAUTH_SECRET=\"auth\"\nSECRET_KEY=\"qu\\\"ote\"\n"
        );
        assert_eq!(build_secrets_fragment("NOTHING=1\n"), "");
    }

    #[test]
    fn a_backslash_is_doubled_and_the_first_line_of_a_key_wins() {
        let env = "CMS_SECRET_KEY=one\\two\nCMS_SECRET_KEY=later\n";
        assert_eq!(
            build_secrets_fragment(env),
            "CMS_SECRET_KEY=\"one\\\\two\"\n"
        );
    }
}
