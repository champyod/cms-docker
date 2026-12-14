//! The injector's section-scoped setter: a key inside its own section is replaced where it stands,
//! a missing key goes at the end of that section, and a missing section is created at EOF.

/// The reference works on `text.splitlines()` and rejoins with `\n`, so this is the one step that
/// drops the file's trailing newline; the service arrays restore it at the end of the run.
pub(crate) fn set_section_key(text: &str, section: &str, key: &str, value: &str) -> String {
    let header = format!("[{section}]");
    let assignment = format!("{key} = {value}");
    let mut out: Vec<String> = Vec::new();
    let mut in_section = false;
    let mut replaced = false;
    for line in text.lines() {
        let stripped = line.trim();
        if stripped.starts_with('[') && stripped.ends_with(']') {
            if in_section && !replaced {
                out.push(assignment.clone());
                replaced = true;
            }
            in_section = stripped == header;
            out.push(line.to_string());
            continue;
        }
        if in_section && !replaced && assigned(line, key) {
            out.push(assignment.clone());
            replaced = true;
            continue;
        }
        out.push(line.to_string());
    }
    if in_section && !replaced {
        out.push(assignment);
    } else if !replaced {
        if out.last().is_some_and(|last| !last.is_empty()) {
            out.push(String::new());
        }
        out.push(header);
        out.push(assignment);
    }
    out.join("\n")
}

fn assigned(line: &str, key: &str) -> bool {
    line.strip_prefix(key)
        .is_some_and(|rest| rest.trim_start().starts_with('='))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_existing_key_is_replaced_inside_its_own_section_only() {
        let text = "[global]\ntemp_dir = \"/tmp\"\n\n[web_server]\ntemp_dir = \"/elsewhere\"\nsecret = \"x\"\n";
        let out = set_section_key(text, "global", "temp_dir", "\"/var/tmp\"");
        assert_eq!(
            out,
            "[global]\ntemp_dir = \"/var/tmp\"\n\n[web_server]\ntemp_dir = \"/elsewhere\"\nsecret = \"x\""
        );
    }

    #[test]
    fn a_missing_key_is_written_at_the_end_of_its_section() {
        let text = "[database]\nurl = \"u\"\n\n\n[worker]\nkeep_sandbox = false\n";
        let out = set_section_key(text, "database", "admin_security_url", "\"s\"");
        assert_eq!(
            out,
            "[database]\nurl = \"u\"\n\n\nadmin_security_url = \"s\"\n[worker]\nkeep_sandbox = false"
        );
    }

    #[test]
    fn a_file_with_no_section_at_all_gets_the_new_section_at_eof_after_a_blank_line() {
        let text = "backdoor = false\n";
        let out = set_section_key(text, "contest_web_server.captcha", "enabled", "false");
        assert_eq!(
            out,
            "backdoor = false\n\n[contest_web_server.captcha]\nenabled = false"
        );
    }

    /// A key whose section is absent is created at EOF, never spliced into the section that happens
    /// to be last in the file.
    #[test]
    fn a_missing_section_is_created_at_eof_even_when_the_file_ends_in_another_one() {
        let text = "[global]\nbackdoor = false\n";
        let out = set_section_key(text, "contest_web_server.captcha", "enabled", "false");
        assert_eq!(
            out,
            "[global]\nbackdoor = false\n\n[contest_web_server.captcha]\nenabled = false"
        );
    }

    #[test]
    fn a_section_that_never_closes_still_gets_its_key() {
        let text = "[global]\nbackdoor = false";
        let out = set_section_key(text, "global", "log_dir", "\"/log\"");
        assert_eq!(out, "[global]\nbackdoor = false\nlog_dir = \"/log\"");
    }
}
