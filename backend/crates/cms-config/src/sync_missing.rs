//! `migrate_missing_keys`' log line: the example's keys the file lacks, counted per section.

use crate::log;
use crate::missing;
use crate::toml_lines as lines;

/// `migrate_missing_keys`: reports the keys the example holds that the file lacks. The merge
/// itself is `missing::migrate`'s.
pub fn missing_keys(before: &str, example: &str, dry_run: bool) -> usize {
    let (_, added) = missing::migrate(before, example);
    if added == 0 {
        return 0;
    }
    let summary = missing_summary(before, example, dry_run);
    if dry_run {
        log::info(&format!("Would migrate {added} new config keys: {summary}"));
    } else {
        log::info(&format!("migrated {added} new config keys: {summary}"));
    }
    added
}

/// The summary of `migrate_missing_keys`: `[section] N keys; ` on a dry run, `[section] k1 k2; ` on
/// a real one, in the order the example's sections appear.
fn missing_summary(before: &str, example: &str, dry_run: bool) -> String {
    let present = section_keys(before);
    let mut order: Vec<String> = Vec::new();
    let mut missing: Vec<(String, Vec<String>)> = Vec::new();
    let mut seen: Vec<String> = present.clone();
    let mut section = String::new();
    for line in example.lines() {
        if let Some(name) = lines::header(line) {
            section = name;
            if !order.contains(&section) {
                order.push(section.clone());
            }
            continue;
        }
        let Some((key, _)) = lines::assignment(line) else {
            continue;
        };
        let full = format!("{section}.{key}");
        if section.is_empty() || seen.contains(&full) {
            continue;
        }
        seen.push(full);
        match missing.iter_mut().find(|(name, _)| name == &section) {
            Some((_, keys)) => keys.push(key),
            None => missing.push((section.clone(), vec![key])),
        }
    }
    let mut out = String::new();
    for name in &order {
        if let Some((_, keys)) = missing.iter().find(|(section, _)| section == name) {
            if dry_run {
                out.push_str(&format!("[{name}] {} keys; ", keys.len()));
            } else {
                out.push_str(&format!("[{name}] {}; ", keys.join(" ")));
            }
        }
    }
    out.trim_end_matches("; ").to_string()
}

/// `migrate_missing_keys`'s `existing_keys` map: `section.key` (or a bare key above any header)
/// for each assignment in the file, without the bare keys when `bare_first` is false.
fn section_keys(text: &str) -> Vec<String> {
    let mut present: Vec<String> = Vec::new();
    let mut section = String::new();
    for line in text.lines() {
        if let Some(name) = lines::header(line) {
            section = name;
            continue;
        }
        if let Some((key, _)) = lines::assignment(line) {
            let full = if section.is_empty() {
                key
            } else {
                format!("{section}.{key}")
            };
            if !present.contains(&full) {
                present.push(full);
            }
        }
    }
    present
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_missing_summary_lists_each_section_with_its_count() {
        let before = "[core]\nA = 1\n";
        let example = "[core]\nA = 1\nB = 2\n[admin]\nC = 3\n";
        assert_eq!(
            missing_summary(before, example, true),
            "[core] 1 keys; [admin] 1 keys"
        );
        assert_eq!(
            missing_summary(before, example, false),
            "[core] B; [admin] C"
        );
    }

    #[test]
    fn a_section_whose_keys_are_all_present_is_left_out() {
        let before = "[core]\nA = 1\n";
        let example = "[core]\nA = 1\n[admin]\nC = 3\n";
        assert_eq!(missing_summary(before, example, true), "[admin] 1 keys");
    }
}
