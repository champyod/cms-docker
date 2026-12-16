//! `.env` values as the shell's `get_env_val` + `env_unquote` read them: the first `KEY=` line wins, and
//! the quoting `__config_sync.sh` wrote is undone so a password with a space reads as the shell reads it.

/// One `.env` as `set -a; source .env` leaves it: the assignments an unquoted line carries, with the
/// quoting undone. A line the shell would refuse (a lone quote, a bad substitution) is skipped whole,
/// the way `source … || true` keeps going, and a shell-style `#` comment is dropped.
pub fn assignments(text: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for line in text.lines() {
        let line = line.trim_start();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((name, rest)) = line.split_once('=') else {
            continue;
        };
        if !is_name(name) {
            continue;
        }
        let Some(value) = parse_value(rest) else {
            continue;
        };
        out.push((name.to_owned(), value));
    }
    out
}

fn is_name(name: &str) -> bool {
    let mut chars = name.chars();
    match chars.next() {
        Some(first) if first.is_ascii_alphabetic() || first == '_' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// The characters a value keeps going through: whitespace and a glued `#` are part of the word, a
/// bare `#` after one ends it (a shell comment); the end of the line ends it too.
fn parse_value(raw: &str) -> Option<String> {
    let mut out = String::new();
    let mut chars = raw.chars().peekable();
    let mut after_space = false;
    loop {
        match chars.peek().copied() {
            None | Some('\n') => break,
            Some('#') if after_space => break,
            Some(' ') | Some('\t') | Some('\r') => {
                after_space = true;
                chars.next();
            }
            Some('"') => {
                after_space = false;
                chars.next();
                out.push_str(&double_quoted(&mut chars)?);
            }
            Some('\'') => {
                after_space = false;
                chars.next();
                out.push_str(&single_quoted(&mut chars)?);
            }
            Some('\\') => {
                after_space = false;
                chars.next();
                out.push(chars.next()?);
            }
            Some('(') => {
                after_space = false;
                out.push_str(&parens(&mut chars)?);
            }
            Some(c) => {
                after_space = false;
                chars.next();
                out.push(c);
            }
        }
    }
    Some(out)
}

/// `$(cmd)`: the shell would run it; this reader keeps the word as written rather than expand it.
fn parens(chars: &mut std::iter::Peekable<std::str::Chars<'_>>) -> Option<String> {
    let open = chars.next()?;
    let mut out = String::from(open);
    let mut depth = 1usize;
    while let Some(c) = chars.next() {
        out.push(c);
        if c == '(' {
            depth += 1;
        } else if c == ')' {
            depth -= 1;
            if depth == 0 {
                return Some(out);
            }
        }
    }
    None
}

fn single_quoted(chars: &mut std::iter::Peekable<std::str::Chars<'_>>) -> Option<String> {
    let mut out = String::new();
    for c in chars.by_ref() {
        if c == '\'' {
            return Some(out);
        }
        out.push(c);
    }
    None
}

/// A double-quoted word: `$NAME` and `${NAME}` expand from the environment, `$(…)` and `$((…))` are
/// outside what this reader resolves so the line is dropped rather than read wrong.
fn double_quoted(chars: &mut std::iter::Peekable<std::str::Chars<'_>>) -> Option<String> {
    let mut out = String::new();
    while let Some(c) = chars.next() {
        match c {
            '"' => return Some(out),
            '\\' => {
                let next = chars.next()?;
                if next == '\n' {
                    continue;
                }
                if next == '"' || next == '\\' || next == '$' || next == '`' {
                    out.push(next);
                } else {
                    out.push('\\');
                    out.push(next);
                }
            }
            '$' => out.push_str(&dollar(chars)?),
            other => out.push(other),
        }
    }
    None
}

fn dollar(chars: &mut std::iter::Peekable<std::str::Chars<'_>>) -> Option<String> {
    match chars.peek().copied()? {
        '{' => {
            chars.next();
            let name: String = chars.by_ref().take_while(|c| *c != '}').collect();
            if !is_name(&name) {
                return None;
            }
            Some(std::env::var(&name).unwrap_or_default())
        }
        '(' => None,
        c if c.is_ascii_alphabetic() || c == '_' => {
            let mut name = String::new();
            while let Some(next) = chars.peek().copied() {
                if next.is_ascii_alphanumeric() || next == '_' {
                    name.push(next);
                    chars.next();
                } else {
                    break;
                }
            }
            Some(std::env::var(&name).unwrap_or_default())
        }
        c if c.is_ascii_digit() || c == '?' || c == '@' || c == '*' || c == '#' => None,
        _ => Some("$".to_owned()),
    }
}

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

    #[test]
    fn assignments_read_what_set_a_source_leaves() {
        let text = "# comment\nA=plain\nB='single quoted'\nD=\"x\\\"y\" # trailing\nBAD='lone\nE=$(cmd)";
        let got = assignments(text);
        assert_eq!(
            got,
            vec![
                ("A".to_owned(), "plain".to_owned()),
                ("B".to_owned(), "single quoted".to_owned()),
                ("D".to_owned(), "x\"y".to_owned()),
                ("E".to_owned(), "$(cmd)".to_owned()),
            ]
        );
    }
}
