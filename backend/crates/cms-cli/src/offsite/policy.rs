//! `set_encryption_policy`: the gate that makes a plaintext shipment impossible to ship silently.
//! No key and no `OFFSITE_ALLOW_PLAINTEXT` override is a refusal, never a quiet plaintext copy; the
//! override ships plaintext loudly, with the banner the script printed; a key always wins over the
//! override, with a warning that the override changes nothing.

use std::process::ExitCode;

use super::{Run, die, warn};
use crate::offsite_text as t;

/// `case "$OFFSITE_ALLOW_PLAINTEXT" in 1|true|yes) 1 ;; 0|""|false|no) 0 ;; *) die ;; esac`.
fn plaintext_allowed(flag: &str) -> Result<bool, ExitCode> {
    match flag {
        "1" | "true" | "yes" => Ok(true),
        "0" | "" | "false" | "no" => Ok(false),
        other => Err(die(&format!("{BAD}{other}'", BAD = t::BAD_PLAINTEXT_FLAG))),
    }
}

pub fn set_encryption_policy(run: &mut Run) -> Result<(), ExitCode> {
    run.plaintext_allowed = plaintext_allowed(&run.plaintext_flag)?;
    if !run.key.is_empty() {
        run.encrypt = true;
        if run.plaintext_allowed {
            warn(t::KEY_AND_OVERRIDE);
        }
        return Ok(());
    }
    if run.plaintext_allowed {
        run.encrypt = false;
        warn_banner(run);
        return Ok(());
    }
    refuse_without_key();
    Err(die(t::REFUSE_PLAINTEXT))
}

fn warn_banner(run: &Run) {
    warn(t::BANNER_RULE);
    warn(t::BANNER_LINES[0]);
    warn(&format!("{}:{} UNENCRYPTED.", run.node, run.remote_path));
    for line in &t::BANNER_LINES[1..] {
        warn(line);
    }
    warn(t::BANNER_RULE);
    warn(t::PLAINTEXT_OVERRIDE_ON);
}

fn refuse_without_key() {
    warn(t::NO_KEY_LINE_1);
    warn(t::NO_KEY_LINE_2);
    warn(t::NO_KEY_LINE_3);
    warn(t::NO_KEY_LINE_4);
    warn(t::NO_KEY_LINE_5);
    warn(t::NO_KEY_EXAMPLE);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_flag_words_mean_what_the_case_statement_said() {
        assert!(matches!(plaintext_allowed("1"), Ok(true)));
        assert!(matches!(plaintext_allowed("true"), Ok(true)));
        assert!(matches!(plaintext_allowed("yes"), Ok(true)));
        assert!(matches!(plaintext_allowed("0"), Ok(false)));
        assert!(matches!(plaintext_allowed(""), Ok(false)));
        assert!(matches!(plaintext_allowed("false"), Ok(false)));
        assert!(matches!(plaintext_allowed("no"), Ok(false)));
        assert!(plaintext_allowed("banana").is_err());
    }
}
