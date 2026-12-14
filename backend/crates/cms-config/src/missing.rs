//! Keys added to the example after a file was created never reach that file, and their secrets then never
//! generate. The pass appends each missing example line to the end of its section, preserving the example's
//! own wording, and creates a section the file never had.

use std::collections::BTreeMap;

/// Returns the rewritten text and how many keys were added.
pub fn migrate(text: &str, example: &str) -> (String, usize) {
    let mut existing: BTreeMap<String, bool> = BTreeMap::new();
    let mut present: BTreeMap<String, bool> = BTreeMap::new();
    let mut section = String::new();
    for line in text.lines() {
        let body = body_of(line);
        if let Some(name) = header(&body) {
            present.insert(name.clone(), true);
            section = name;
            continue;
        }
        if !section.is_empty()
            && let Some(key) = assigned(&body)
        {
            existing.insert(format!("{section}.{key}"), true);
        }
    }

    let mut pending: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut order: Vec<String> = Vec::new();
    let mut seen: BTreeMap<String, bool> = BTreeMap::new();
    let mut total = 0;
    section = String::new();
    for line in example.lines() {
        let body = body_of(line);
        if let Some(name) = header(&body) {
            section = name;
            if !seen.contains_key(&section) {
                order.push(section.clone());
                seen.insert(section.clone(), true);
            }
            continue;
        }
        if let Some(key) = assigned(&body) {
            if section.is_empty() {
                continue;
            }
            let full = format!("{section}.{key}");
            if existing.contains_key(&full) {
                continue;
            }
            let raw = line.trim();
            if raw.is_empty() {
                continue;
            }
            pending
                .entry(section.clone())
                .or_default()
                .push(raw.to_string());
            existing.insert(full, true);
            total += 1;
        }
    }
    if total == 0 {
        return (text.to_string(), 0);
    }

    let mut out = String::with_capacity(text.len() + 64 * total);
    let mut previous = String::new();
    for line in text.lines() {
        let body = body_of(line);
        if let Some(name) = header(&body) {
            append_pending(&previous, &mut pending, &mut out);
            previous = name;
        }
        out.push_str(line);
        out.push('\n');
    }
    append_pending(&previous, &mut pending, &mut out);
    for name in order {
        if let Some(lines) = pending.remove(&name) {
            if !present.contains_key(&name) {
                out.push('\n');
                out.push_str(&format!("[{name}]\n"));
            }
            for line in lines {
                out.push_str(&line);
                out.push('\n');
            }
        }
    }
    (out, total)
}

fn append_pending(section: &str, pending: &mut BTreeMap<String, Vec<String>>, out: &mut String) {
    if section.is_empty() {
        return;
    }
    if let Some(lines) = pending.remove(section) {
        for line in lines {
            out.push_str(&line);
            out.push('\n');
        }
    }
}

fn body_of(line: &str) -> String {
    line.split('#').next().unwrap_or("").trim().to_string()
}

fn header(body: &str) -> Option<String> {
    let inner = body.strip_prefix('[')?.strip_suffix(']')?;
    if inner.is_empty() || !inner.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return None;
    }
    Some(inner.to_string())
}

fn assigned(body: &str) -> Option<String> {
    let (name, _) = body.split_once('=')?;
    let name = name.trim();
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return None;
    }
    Some(name.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_missing_key_lands_at_the_end_of_its_section() {
        let text = "[core]\nA = 1\n[admin]\nB = 2\n";
        let example = "[core]\nA = 1\nC = 3  # new\n[admin]\nB = 2\n";
        let (out, count) = migrate(text, example);
        assert_eq!(count, 1);
        assert!(out.contains("A = 1\nC = 3  # new\n[admin]"));
    }

    #[test]
    fn a_section_the_file_never_had_is_created_at_the_end() {
        let text = "[core]\nA = 1\n";
        let example = "[core]\nA = 1\n[brandnew]\nK = 9\n";
        let (out, count) = migrate(text, example);
        assert_eq!(count, 1);
        assert!(out.ends_with("\n[brandnew]\nK = 9\n"));
    }

    #[test]
    fn a_key_the_file_already_has_is_not_duplicated() {
        let text = "[core]\nA = 1\n";
        let example = "[core]\nA = 2\n";
        let (out, count) = migrate(text, example);
        assert_eq!(count, 0);
        assert_eq!(out, text);
    }

    #[test]
    fn the_example_line_keeps_its_comment() {
        let text = "[core]\n";
        let example = "[core]\nNEW = \"\"   # kept\n";
        let (out, _) = migrate(text, example);
        assert!(out.contains("NEW = \"\"   # kept\n"));
    }
}
