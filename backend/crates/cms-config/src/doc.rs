//! The config.toml document as the writer reads it: `[section]` headers and `key = value` scalars,
//! first definition wins, and the value keeps its spelling until a quoting layer decides otherwise.

use std::collections::BTreeMap;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Key {
    pub section: String,
    pub name: String,
    pub value: String,
}

#[derive(Debug, Default)]
pub struct Doc {
    keys: Vec<Key>,
    sections: Vec<String>,
}

impl Doc {
    pub fn parse(text: &str) -> Doc {
        Doc::parse_quiet(text, false)
    }

    /// `parse_toml` with its two duplicate-key warnings on stderr, in the reference's own words.
    pub fn parse_warn(text: &str) -> Doc {
        Doc::parse_quiet(text, true)
    }

    fn parse_quiet(text: &str, warn: bool) -> Doc {
        let mut doc = Doc::default();
        let mut first_section: BTreeMap<String, String> = BTreeMap::new();
        let mut first_line: BTreeMap<(String, String), usize> = BTreeMap::new();
        let mut section = String::new();
        for (index, raw) in text.lines().enumerate() {
            let lineno = index + 1;
            let line = raw.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            if let Some(name) = header_name(line) {
                if !doc.sections.iter().any(|s| s == &name) {
                    doc.sections.push(name.clone());
                }
                section = name;
                continue;
            }
            let Some((name, raw_value)) = assigned_key(line) else {
                continue;
            };
            if !section.starts_with("db_") {
                if let Some(earlier) = first_section.get(&name)
                    && earlier != &section
                {
                    if warn {
                        eprintln!(
                            "[WARN] duplicate key '{name}' in [{section}] at line {lineno} — already defined in [{earlier}]; keeping that section's value, ignoring this one"
                        );
                    }
                    continue;
                }
                first_section.insert(name.clone(), section.clone());
            }
            if let Some(first) = first_line.get(&(section.clone(), name.clone())) {
                if warn {
                    eprintln!(
                        "[WARN] duplicate key [{section}] {name} at line {lineno} — already defined at line {first}; keeping the first value, ignoring this one"
                    );
                }
                continue;
            }
            first_line.insert((section.clone(), name.clone()), lineno);
            doc.keys.push(Key {
                section: section.clone(),
                name,
                value: toml_value(raw_value),
            });
        }
        doc
    }

    pub fn get(&self, section: &str, name: &str) -> Option<&str> {
        self.find(section, name).map(|key| key.value.as_str())
    }

    pub fn has_section(&self, section: &str) -> bool {
        self.sections.iter().any(|s| s == section)
    }

    /// The first definition of a name across every section: the reference reads a key without naming a
    /// section, so a section that also defines it later must not win.
    pub fn first(&self, name: &str) -> Option<&str> {
        self.keys
            .iter()
            .find(|key| key.name == name)
            .map(|key| key.value.as_str())
    }

    pub fn defines(&self, name: &str) -> bool {
        self.keys.iter().any(|key| key.name == name)
    }

    /// The section a name is first defined in, with its value: a key promoted from a retired env file has to
    /// fill the line that already holds the name, not create a second one.
    pub fn lookup(&self, name: &str) -> Option<(String, String)> {
        self.keys
            .iter()
            .find(|key| key.name == name)
            .map(|key| (key.section.clone(), key.value.clone()))
    }

    pub fn keys_of(&self, section: &str) -> impl Iterator<Item = &Key> {
        self.keys.iter().filter(move |k| k.section == section)
    }

    pub fn set(&mut self, section: &str, name: &str, value: &str) {
        if let Some(index) = self
            .keys
            .iter()
            .position(|k| k.section == section && k.name == name)
        {
            self.keys[index].value = value.to_string();
        }
    }

    pub fn set_or_append(&mut self, section: &str, name: &str, value: &str) {
        match self
            .keys
            .iter()
            .position(|k| k.section == section && k.name == name)
        {
            Some(index) => self.keys[index].value = value.to_string(),
            None => self.keys.push(Key {
                section: section.to_string(),
                name: name.to_string(),
                value: value.to_string(),
            }),
        }
    }

    fn find(&self, section: &str, name: &str) -> Option<&Key> {
        self.keys
            .iter()
            .find(|k| k.section == section && k.name == name)
    }
}

/// One line of a file this writer owns: the value quoted and escaped, the comment gone, because the
/// reference's own writes replace the whole line.
pub fn toml_entry(key: &str, value: &str) -> String {
    let escaped = value.replace('\\', "\\\\").replace('"', "\\\"");
    format!("{key} = \"{escaped}\"")
}

/// The value of the text after the `=`: a quoted string is decoded, a bare one ends at a comment.
pub fn value_of(raw: &str) -> String {
    toml_value(raw)
}

fn header_name(line: &str) -> Option<String> {
    let inner = line.strip_prefix('[')?;
    let close = inner.find(']')?;
    let name = &inner[..close];
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return None;
    }
    let rest = inner[close + 1..].trim();
    if !rest.is_empty() && !rest.starts_with('#') {
        return None;
    }
    Some(name.to_string())
}

fn assigned_key(line: &str) -> Option<(String, &str)> {
    let (name, rest) = line.split_once('=')?;
    let name = name.trim();
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return None;
    }
    Some((name.to_string(), rest.trim_start()))
}

/// TOML allows `#` and escapes inside a quoted string, so cutting at the first `#` would truncate a
/// legitimate value; only a bare value ends at a comment.
fn toml_value(raw: &str) -> String {
    if let Some(rest) = raw.strip_prefix('"') {
        let mut out = String::new();
        let mut chars = rest.chars();
        while let Some(ch) = chars.next() {
            match ch {
                '"' => break,
                '\\' => match chars.as_str().chars().next() {
                    Some('"') => {
                        chars.next();
                        out.push('"');
                    }
                    Some('\\') => {
                        chars.next();
                        out.push('\\');
                    }
                    _ => out.push('\\'),
                },
                other => out.push(other),
            }
        }
        return out;
    }
    if let Some(rest) = raw.strip_prefix('\'') {
        return rest.split('\'').next().unwrap_or("").to_string();
    }
    raw.split('#').next().unwrap_or("").trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_definition_wins_across_sections() {
        let doc = Doc::parse("[core]\nA = \"one\"\n[admin]\nA = \"two\"\n");
        assert_eq!(doc.get("core", "A"), Some("one"));
        assert_eq!(doc.get("admin", "A"), None);
    }

    #[test]
    fn db_profiles_keep_their_own_keys() {
        let doc = Doc::parse("[db_default]\nPOSTGRES_DB = \"cmsdb\"\n");
        assert!(doc.has_section("db_default"));
        assert_eq!(doc.get("db_default", "POSTGRES_DB"), Some("cmsdb"));
    }

    #[test]
    fn a_bare_value_stops_at_a_comment() {
        let doc = Doc::parse("[core]\nPORT = 5432 # host port\n");
        assert_eq!(doc.get("core", "PORT"), Some("5432"));
    }

    #[test]
    fn a_hash_inside_quotes_is_part_of_the_value() {
        let doc = Doc::parse("[core]\nURL = \"http://x/#frag\"\n");
        assert_eq!(doc.get("core", "URL"), Some("http://x/#frag"));
    }

    #[test]
    fn an_escaped_quote_does_not_end_the_value() {
        let doc = Doc::parse("[core]\nT = \"a\\\"b\"\n");
        assert_eq!(doc.get("core", "T"), Some("a\"b"));
    }
}
