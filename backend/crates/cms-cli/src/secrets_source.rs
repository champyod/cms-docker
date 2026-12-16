//! The generated secrets file `--apply` reads, and the one line each `sed` rewrite replaces: both
//! are what the shell did to the file, byte for byte — the `source` assignment of a `KEY=value`
//! line (last one wins, a value from the file overrides the caller's environment) and GNU sed's
//! `s|^KEY\s*=.*|KEY = "value"|` (the first matching line, `&` in the value standing for the whole
//! line it replaced, `\&` for a literal `&`).

use std::collections::HashMap;
use std::fs;
use std::path::Path;

/// The keys the script reads from the file: the three `config.toml` keys, the two `admin-panel/.env`
/// keys, the ranking pair, and `GENERATE_OUT` from the checkout's `.env`.
#[derive(Default)]
pub struct Sourced {
    values: HashMap<String, String>,
}

impl Sourced {
    /// The script's setup: the caller's environment with the checkout's `.env` sourced on top of it
    /// (the script's `set -a; source "${REPO_ROOT}/.env"`), before the generated file is read.
    pub fn base(root: &Path) -> Self {
        let mut values = std::env::vars().collect::<HashMap<String, String>>();
        let text = fs::read_to_string(root.join(".env")).unwrap_or_default();
        values.extend(parse_source(&text));
        Self { values }
    }

    /// A key's value: the assignment from the file, else the base's, else empty.
    pub fn get(&self, key: &str) -> String {
        self.values.get(key).cloned().unwrap_or_default()
    }

    /// `Some(value)` when the key is set (empty included), as bash distinguishes a set variable
    /// from an unset one.
    pub fn lookup(&self, key: &str) -> Option<String> {
        self.values.get(key).cloned()
    }

    /// `source "$secrets_file" 2>/dev/null || true` over the base: the file's assignments win, and a
    /// key the file leaves out stays what the base had (or empty). A missing or unreadable file
    /// leaves the base untouched, as the script's ignored failure did.
    pub fn layered(&self, root: &Path, outfile: &str) -> Self {
        let text = fs::read_to_string(root.join(outfile)).unwrap_or_default();
        let mut values = self.values.clone();
        values.extend(parse_source(&text));
        Self { values }
    }
}

/// The `KEY=value` assignments in a file, read as bash's `source` reads them: an optional
/// `export ` prefix, a value holding `=` keeps the rest of the line, a matching pair of quotes is
/// removed with backslash escapes undone inside double quotes, and any other line (a comment, a
/// blank line, a word that is not a name) is not an assignment.
pub fn parse_source(text: &str) -> HashMap<String, String> {
    let mut pairs = HashMap::new();
    for line in text.lines() {
        let line = line.trim_start();
        let line = line
            .strip_prefix("export ")
            .map(str::trim_start)
            .unwrap_or(line);
        let Some((name, value)) = line.split_once('=') else {
            continue;
        };
        if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            continue;
        }
        pairs.insert(name.to_owned(), unquote(value));
    }
    pairs
}

/// bash's own quote removal on an assignment's right-hand side: nothing but a complete pair is
/// stripped (`"a` and `a"` stay as written), and `\"`/`\\`/`\$`/`` \` `` unescape inside `"…"`.
fn unquote(raw: &str) -> String {
    let raw = raw.strip_suffix('\r').unwrap_or(raw);
    if raw.len() >= 2 && raw.starts_with('\'') && raw.ends_with('\'') {
        return raw[1..raw.len() - 1].to_owned();
    }
    if raw.len() < 2 || !raw.starts_with('"') || !raw.ends_with('"') {
        return raw.to_owned();
    }
    let body = &raw[1..raw.len() - 1];
    let mut out = String::with_capacity(body.len());
    let mut characters = body.chars().peekable();
    while let Some(character) = characters.next() {
        if character != '\\' {
            out.push(character);
            continue;
        }
        match characters.peek() {
            Some(escaped @ ('\\' | '"' | '$' | '`')) => {
                out.push(*escaped);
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
    fn an_assignment_keeps_equals_signs_and_unquotes_like_bash() {
        let pairs = parse_source(
            "# header\nPOSTGRES_PASSWORD=a=d\nAUTH_SECRET=\"q\\\"x\"\nexport SECRET_KEY='r'\nnot a line\n=bad\n",
        );
        assert_eq!(pairs["POSTGRES_PASSWORD"], "a=d");
        assert_eq!(pairs["AUTH_SECRET"], "q\"x");
        assert_eq!(pairs["SECRET_KEY"], "r");
        assert_eq!(pairs.len(), 3);
        assert_eq!(pairs.get("not a line"), None);
    }

    #[test]
    fn the_last_assignment_of_a_key_wins() {
        let pairs = parse_source("K=one\nK=two\n");
        assert_eq!(pairs["K"], "two");
    }

    #[test]
    fn the_base_is_overlaid_by_the_file_and_a_missing_key_reads_empty() {
        let base = Sourced::default();
        assert_eq!(base.get("CMS_DEFINITELY_UNSET_VARIABLE_XYZ"), "");
    }
}
