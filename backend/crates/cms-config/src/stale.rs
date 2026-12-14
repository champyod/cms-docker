//! A key belongs to the section that first declares it. A later non-`db_*` section holding the same name is
//! a stale copy the tooling never reads, so the writer drops the line and keeps the first one.

/// Returns how many lines were dropped.
pub fn drop_copies(text: &mut String) -> usize {
    let mut first: Vec<(String, String)> = Vec::new();
    let mut section = String::new();
    let mut dropped = 0;
    let mut out = String::with_capacity(text.len());
    for line in text.lines() {
        if let Some(name) = header(line) {
            section = name;
            out.push_str(line);
            out.push('\n');
            continue;
        }
        if let Some(key) = assigned(line)
            && !section.starts_with("db_")
        {
            if let Some((_, owner)) = first.iter().find(|(name, _)| name == &key) {
                if owner != &section {
                    dropped += 1;
                    continue;
                }
            } else {
                first.push((key.clone(), section.clone()));
            }
        }
        out.push_str(line);
        out.push('\n');
    }
    if dropped > 0 {
        *text = out;
    }
    dropped
}

fn header(line: &str) -> Option<String> {
    let body = line.split('#').next().unwrap_or("").trim();
    let inner = body.strip_prefix('[')?.strip_suffix(']')?;
    if inner.is_empty() || !inner.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return None;
    }
    Some(inner.to_string())
}

fn assigned(line: &str) -> Option<String> {
    let body = line.split('#').next().unwrap_or("").trim();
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
    fn a_copy_in_a_later_section_is_dropped() {
        let mut text = String::from("[admin]\nPORT = 1\n[infra]\nPORT = 2\nX = 3\n");
        assert_eq!(drop_copies(&mut text), 1);
        assert!(text.contains("[admin]\nPORT = 1\n[infra]\nX = 3"));
    }

    #[test]
    fn a_key_repeated_in_its_own_section_is_left_alone() {
        let mut text = String::from("[admin]\nPORT = 1\nPORT = 2\n");
        assert_eq!(drop_copies(&mut text), 0);
        assert_eq!(text, "[admin]\nPORT = 1\nPORT = 2\n");
    }

    #[test]
    fn a_db_profile_may_repeat_a_key() {
        let mut text = String::from("[admin]\nPORT = 1\n[db_other]\nPORT = 2\n");
        assert_eq!(drop_copies(&mut text), 0);
    }

    #[test]
    fn a_commented_line_is_not_a_copy() {
        let mut text = String::from("[admin]\nPORT = 1\n[infra]\n# PORT = 2\n");
        assert_eq!(drop_copies(&mut text), 0);
    }
}
