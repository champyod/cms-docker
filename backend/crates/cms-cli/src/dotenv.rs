//! `.env` values as the shell's `get_env_val` + `env_unquote` read them: the first `KEY=` line wins, and
//! the quoting `__config_sync.sh` wrote is undone so a password with a space reads as the shell reads it.

pub fn value(text: &str, key: &str) -> Option<String> {
    let line = text
        .lines()
        .find(|line| line.split_once('=').is_some_and(|(name, _)| name == key))?;
    let raw = line.split_once('=').map_or("", |(_, value)| value);
    Some(unquote(&raw.replace('\r', "")))
}

/// A value with the default the scripts apply when the key is missing or empty.
pub fn value_or(text: &str, key: &str, fallback: &str) -> String {
    value(text, key)
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| fallback.to_owned())
}

fn unquote(raw: &str) -> String {
    let quoted = raw.len() >= 2
        && ((raw.starts_with('\'') && raw.ends_with('\''))
            || (raw.starts_with('"') && raw.ends_with('"')));
    if !quoted {
        return raw.to_owned();
    }
    let body = &raw[1..raw.len() - 1];
    if raw.starts_with('\'') {
        return body.to_owned();
    }
    let mut out = String::with_capacity(body.len());
    let mut characters = body.chars();
    while let Some(character) = characters.next() {
        if character != '\\' {
            out.push(character);
            continue;
        }
        match characters.clone().next() {
            Some(escaped @ ('\\' | '"' | '$' | '`')) => {
                out.push(escaped);
                characters.next();
            }
            _ => out.push('\\'),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_line_for_a_key_wins_and_a_later_one_is_ignored() {
        let text = "POSTGRES_USER=cmsuser\nPOSTGRES_PASSWORD=first\nPOSTGRES_PASSWORD=second\n";
        assert_eq!(value(text, "POSTGRES_PASSWORD").as_deref(), Some("first"));
        assert_eq!(value(text, "POSTGRES_DB"), None);
    }

    #[test]
    fn a_quoted_value_reads_as_the_shell_reads_it() {
        assert_eq!(unquote("'CMS restricted'"), "CMS restricted");
        assert_eq!(unquote("\"a\\$b\\\\c\""), "a$b\\c");
        assert_eq!(unquote("plain"), "plain");
        assert_eq!(unquote("\"keep\\n\""), "keep\\n");
    }
}
