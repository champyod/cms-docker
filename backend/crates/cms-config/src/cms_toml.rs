//! `config/cms.toml`: the classic services' own TOML, rendered from the same config.toml the env
//! files come from. The template is copied first, then the keys the writer owns are written into it.

mod captcha;
mod keys;
mod ranking;
mod sections;
mod services;

use std::path::Path;

use crate::doc::Doc;
use crate::env;

pub const SAMPLE: &str = "config/cms.sample.toml";

pub fn render(root: &Path, doc: &Doc) -> Result<String, String> {
    let path = root.join(SAMPLE);
    let text = std::fs::read_to_string(&path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    let settings = Settings { doc };
    let text = keys::rewrite(&text, &settings);
    let text = services::inject(&text, &settings);
    ranking::rerender(&text, |name| std::env::var(name).ok())
}

/// The values the injector reads. It runs with the shell env `.env` was sourced into, so a name
/// `.env` carries arrives as the config.toml value, and only a name the file does not carry falls
/// through to the process environment.
pub(crate) struct Settings<'a> {
    doc: &'a Doc,
}

impl<'a> Settings<'a> {
    pub(crate) fn get(&self, name: &str) -> Option<String> {
        env::SECTIONS
            .iter()
            .find_map(|section| self.doc.get(section, name))
            .map(str::to_string)
            .or_else(|| std::env::var(name).ok())
    }

    pub(crate) fn trimmed(&self, name: &str) -> String {
        self.get(name).unwrap_or_default().trim().to_string()
    }

    /// `ADMIN_SECURITY_DATABASE_URL` is the one name the shell reads from its own environment ahead
    /// of the file.
    pub(crate) fn env_first(&self, name: &str) -> String {
        std::env::var(name)
            .ok()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| self.trimmed(name))
    }

    /// Every `name = value` pair the `.env` writer emits, in the order it emits them.
    pub(crate) fn env_pairs(&self) -> Vec<(&'a str, &'a str)> {
        let mut pairs = Vec::new();
        for section in env::SECTIONS {
            for key in self.doc.keys_of(section) {
                pairs.push((key.name.as_str(), key.value.as_str()));
            }
        }
        pairs
    }
}

#[cfg(test)]
impl<'a> Settings<'a> {
    pub(crate) fn for_test(doc: &'a Doc) -> Settings<'a> {
        Settings { doc }
    }
}

pub(crate) fn defaulted(value: Option<String>, fallback: &str) -> String {
    value
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| fallback.to_string())
}

/// The `1`/`0` the config uses for booleans, spelled the way TOML reads them.
pub(crate) fn bool_word(raw: &str) -> String {
    match raw {
        "1" => "true".to_string(),
        "0" => "false".to_string(),
        other => other.to_string(),
    }
}

pub(crate) fn toml_escape(value: &str) -> String {
    value.replace('\\', "\\\\").replace('"', "\\\"")
}

/// `urllib.parse.quote(safe='')` and the ranking script's own encoder keep the same unreserved set,
/// so one encoder answers for the database URL and the ranking userinfo alike.
pub(crate) fn url_encode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'~' | b'-') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// Rewrites whole lines and keeps each line's own terminator: only the section writer collapses the
/// file's final newline, so every other step has to leave it where it found it.
pub(crate) fn map_lines(text: &str, mut edit: impl FnMut(&str) -> Option<String>) -> String {
    let mut out = String::with_capacity(text.len());
    for chunk in text.split_inclusive('\n') {
        let (body, terminator) = match chunk.strip_suffix('\n') {
            Some(body) => (body, "\n"),
            None => (chunk, ""),
        };
        match edit(body) {
            Some(edited) => out.push_str(&edited),
            None => out.push_str(body),
        }
        out.push_str(terminator);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_url_encoder_keeps_only_the_unreserved_characters() {
        assert_eq!(url_encode("cms-ranking_pw.1~"), "cms-ranking_pw.1~");
        assert_eq!(url_encode("a b:c@d/e"), "a%20b%3Ac%40d%2Fe");
    }

    #[test]
    fn a_toml_string_escapes_the_two_characters_that_would_end_it() {
        assert_eq!(toml_escape("a\"b\\c"), "a\\\"b\\\\c");
    }

    #[test]
    fn a_missing_template_names_the_path_it_looked_for() {
        let root = std::env::temp_dir().join(format!("cms-cms-toml-{}", std::process::id()));
        let error = render(&root, &Doc::parse("[core]\n")).unwrap_err();
        assert!(error.contains("config/cms.sample.toml"), "{error}");
    }
}
