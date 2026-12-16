//! The one line each `sed -i` rewrite of `--apply` replaces: GNU sed's `s|^KEY\s*=.*|KEY = "value"|`
//! (the first matching line, `&` in the value standing for the whole line it replaced, `\&` for a
//! literal `&`) and `s|^KEY=.*|KEY=value|` in `admin-panel/.env`.

use std::fs;
use std::path::Path;

/// `grep -q "^${key}\s*="`: the line starts with the key, then whitespace, then `=`. `key` is a
/// fixed string (the three keys hold no regex metacharacter), and `\s` is the whitespace set.
pub fn matches_key_line(line: &str, key: &str) -> bool {
    let Some(rest) = line.strip_prefix(key) else {
        return false;
    };
    rest.trim_start_matches([' ', '\t', '\x0b', '\x0c', '\r'])
        .starts_with('=')
}

/// The byte span of the first line `sed`'s `^KEY\s*=.*` reaches, its trailing `\r` included; `None`
/// when no line matches (`grep -q` failed, so the script warned and returned 1).
pub fn first_key_line(text: &str, key: &str) -> Option<(usize, usize)> {
    span_of_first_line(text, |body| matches_key_line(body, key))
}

/// The byte span of the first line starting with `prefix` (`sed`'s `^KEY=.*` in `admin-panel/.env`).
pub fn first_line_with_prefix(text: &str, prefix: &str) -> Option<(usize, usize)> {
    span_of_first_line(text, |body| body.starts_with(prefix))
}

fn span_of_first_line(text: &str, matches: impl Fn(&str) -> bool) -> Option<(usize, usize)> {
    let mut offset = 0;
    for line in text.split_inclusive('\n') {
        let body = line.strip_suffix('\n').unwrap_or(line);
        let body = body.strip_suffix('\r').unwrap_or(body);
        if matches(body) {
            return Some((offset, offset + body.len()));
        }
        offset += line.len();
    }
    None
}

/// GNU sed's `s|PATTERN|REPLACEMENT|` expansion: `&` is the text the pattern matched (the line),
/// `\&` a literal `&`, `\\` a literal `\`, and `\|` the delimiter, also literal. The replacement
/// the script writes is `KEY = "value"` for `config.toml` and `KEY=value` for `admin-panel/.env`;
/// a value that itself holds `&` or `\` is what `sed` would have written, read back, and that is
/// what this expands.
pub fn sed_replace(replacement: &str, matched: &str) -> String {
    let mut out = String::with_capacity(replacement.len());
    let mut characters = replacement.chars();
    while let Some(character) = characters.next() {
        match character {
            '&' => out.push_str(matched),
            '\\' => match characters.next() {
                Some('&') => out.push('&'),
                Some('\\') => out.push('\\'),
                Some('|') => out.push('|'),
                Some(other) => {
                    out.push('\\');
                    out.push(other);
                }
                None => out.push('\\'),
            },
            other => out.push(other),
        }
    }
    out
}

/// One `sed -i` on `path`: replace the span's line with `sed_replace(replacement, line)` and keep
/// the line's own newline.
pub fn patch_first_line(
    path: &Path,
    span: (usize, usize),
    replacement: &str,
) -> std::io::Result<()> {
    let text = fs::read_to_string(path)?;
    let (at, end) = span;
    let matched = &text[at..end];
    let newlined = text[end..].starts_with('\n');
    let mut edited = String::with_capacity(text.len() + replacement.len());
    edited.push_str(&text[..at]);
    edited.push_str(&sed_replace(replacement, matched));
    if newlined {
        edited.push('\n');
    }
    edited.push_str(&text[end + usize::from(newlined)..]);
    fs::write(path, edited)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_toml_and_env_lines_are_the_ones_the_script_patches() {
        assert!(matches_key_line(
            "POSTGRES_PASSWORD = \"x\"",
            "POSTGRES_PASSWORD"
        ));
        assert!(matches_key_line(
            "POSTGRES_PASSWORD\t=\"x\"",
            "POSTGRES_PASSWORD"
        ));
        assert!(matches_key_line(
            "POSTGRES_PASSWORD = \"x\"\r",
            "POSTGRES_PASSWORD"
        ));
        assert!(!matches_key_line(
            "POSTGRES_PASSWORD_X = \"x\"",
            "POSTGRES_PASSWORD"
        ));
        assert!(!matches_key_line(
            " # POSTGRES_PASSWORD = \"x\"",
            "POSTGRES_PASSWORD"
        ));
        assert!(!matches_key_line(
            "POSTGRES_PASSWORDX = \"x\"",
            "POSTGRES_PASSWORD"
        ));
        assert_eq!(first_key_line("a\nKEY = 1\nKEY = 2\n", "KEY"), Some((2, 9)));
        assert_eq!(first_key_line("xKEY = 1\n", "KEY"), None);
        assert_eq!(
            first_line_with_prefix("A=1\nB=2\nBTY=3\n", "B="),
            Some((4, 7))
        );
    }

    #[test]
    fn sed_ampersand_is_the_matched_line_and_backslash_escapes_it() {
        let line = "AUTH_SECRET = \"old\"";
        assert_eq!(
            sed_replace("AUTH_SECRET = \"v\"", line),
            "AUTH_SECRET = \"v\""
        );
        assert_eq!(sed_replace("X&", line), format!("X{line}"));
        assert_eq!(sed_replace("\\&x", line), "&x");
        assert_eq!(sed_replace("a\\\\b", line), "a\\b");
        assert_eq!(sed_replace("a\\|b", line), "a|b");
    }
}
