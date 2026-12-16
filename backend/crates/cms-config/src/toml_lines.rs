//! The raw-line readers the reference's migrations use: a header is `[name]`, a definition is
//! `key = value`, and nothing else in the file is looked at. They read the file text, not the parsed
//! document, because the migrations rewrite the lines they compared.

/// `toml_trim`: the leading and trailing whitespace of a line, with any `\r` dropped first.
pub fn trim(raw: &str) -> &str {
    raw.trim_end_matches('\r')
        .trim_matches(|c: char| c.is_ascii_whitespace())
}

/// The section header a line carries: `[name]` with nothing else on the line after a comment.
pub fn header(line: &str) -> Option<String> {
    let body = trim(line.split('#').next().unwrap_or(""));
    let inner = body.strip_prefix('[')?.strip_suffix(']')?;
    if inner.is_empty() || !inner.chars().all(is_name_char) {
        return None;
    }
    Some(inner.to_string())
}

/// The key a `key = …` line defines, with the rest of the line after the first `=`.
pub fn assignment(line: &str) -> Option<(String, &str)> {
    let body = trim(line.split('#').next().unwrap_or(""));
    let (name, rest) = body.split_once('=')?;
    let name = name.trim();
    if name.is_empty() || !name.chars().all(is_name_char) {
        return None;
    }
    Some((name.to_string(), rest.trim_start()))
}

pub fn is_name_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// `toml_value_of_key`: the value of the first line defining `want`, in any section.
pub fn value_of_key(text: &str, want: &str) -> Option<String> {
    text.lines().find_map(|line| {
        let (key, rest) = assignment(line)?;
        (key == want).then(|| crate::doc::value_of(rest))
    })
}

/// `toml_defines_key`: an empty value still counts as the key being defined.
pub fn defines_key(text: &str, want: &str) -> bool {
    text.lines()
        .any(|line| assignment(line).is_some_and(|(key, _)| key == want))
}

/// `toml_section_of_key`: the section the first definition of `want` sits in, empty when the line
/// is above every header, `None` when the file never defines it.
pub fn section_of_key(text: &str, want: &str) -> Option<String> {
    let mut section = String::new();
    for line in text.lines() {
        if let Some(name) = header(line) {
            section = name;
        } else if let Some((key, _)) = assignment(line)
            && key == want
        {
            return Some(section);
        }
    }
    None
}

/// `toml_value_in_section`: the first value of `want_key` inside `want_section` only.
pub fn value_in_section(text: &str, want_section: &str, want_key: &str) -> Option<String> {
    let mut section = String::new();
    for line in text.lines() {
        if let Some(name) = header(line) {
            section = name;
        } else if let Some((key, rest)) = assignment(line)
            && key == want_key
            && section == want_section
        {
            return Some(crate::doc::value_of(rest));
        }
    }
    None
}

/// `toml_key_in_section`: whether the file defines `want_key` inside `want_section`.
pub fn key_in_section(text: &str, want_section: &str, want_key: &str) -> bool {
    let mut section = String::new();
    for line in text.lines() {
        if let Some(name) = header(line) {
            section = name;
        } else if let Some((key, _)) = assignment(line)
            && key == want_key
            && section == want_section
        {
            return true;
        }
    }
    false
}

/// `toml_section_exists`: whether the file carries a `[want]` header at all.
pub fn section_exists(text: &str, want: &str) -> bool {
    text.lines()
        .any(|line| header(line).is_some_and(|name| name == want))
}

/// `toml_entry`: a value written with the two escapes the reader decodes.
pub fn entry(key: &str, value: &str) -> String {
    crate::doc::toml_entry(key, value)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "[core]\nA = \"1\"  # one\nB =\n[db_default]\nPOSTGRES_DB = \"cmsdb\"\n";

    #[test]
    fn a_key_is_found_across_sections_and_an_empty_one_still_counts() {
        assert_eq!(value_of_key(SAMPLE, "A").as_deref(), Some("1"));
        assert!(defines_key(SAMPLE, "B"));
        assert!(defines_key(SAMPLE, "POSTGRES_DB"));
        assert!(!defines_key(SAMPLE, "MISSING"));
    }

    #[test]
    fn a_section_is_the_header_above_the_first_definition() {
        assert_eq!(section_of_key(SAMPLE, "A").as_deref(), Some("core"));
        assert_eq!(
            section_of_key(SAMPLE, "POSTGRES_DB").as_deref(),
            Some("db_default")
        );
        assert_eq!(section_of_key("X = 1\n", "X").as_deref(), Some(""));
        assert_eq!(section_of_key(SAMPLE, "MISSING"), None);
    }

    #[test]
    fn a_section_scoped_read_ignores_the_other_sections_copy() {
        assert_eq!(
            value_in_section(SAMPLE, "db_default", "POSTGRES_DB").as_deref(),
            Some("cmsdb")
        );
        assert_eq!(value_in_section(SAMPLE, "core", "POSTGRES_DB"), None);
        assert!(key_in_section(SAMPLE, "core", "A"));
        assert!(!key_in_section(SAMPLE, "db_default", "A"));
        assert!(section_exists(SAMPLE, "db_default"));
        assert!(!section_exists(SAMPLE, "db_staging"));
    }

    #[test]
    fn a_trimmed_line_drops_the_carriage_return_first() {
        assert_eq!(trim("  a = 1 \r"), "a = 1");
        assert_eq!(entry("K", "a\"b"), "K = \"a\\\"b\"");
    }
}
