//! The script's final `if [[ "$MODE" == "apply" ]] … else … fi`: apply creates the remote directory,
//! ships every archive and records the outcome; dry-run prints the commands it would run.

use std::process::{Command, ExitCode};

use super::{Run, die, info, ship, warn};
use crate::offsite_text as t;

pub fn sync(run: &Run, archives: &[String]) -> Result<(), ExitCode> {
    if run.is_apply {
        apply(run, archives)
    } else {
        dry_run(run, archives);
        Ok(())
    }
}

fn apply(run: &Run, archives: &[String]) -> Result<(), ExitCode> {
    let ssh_code = Command::new("ssh")
        .arg(&run.node)
        .arg(format!("mkdir -p '{}'", run.remote_dir()))
        .status();
    let ssh_code = match ssh_code {
        Ok(s) => s.code().unwrap_or(1),
        Err(_) => 127,
    };
    if ssh_code != 0 {
        warn(&format!(
            "{}{}{}{} (ssh status {ssh_code}{}",
            t::SSH_FAILED_PREFIX,
            run.remote_dir(),
            t::SSH_FAILED_MID,
            run.node,
            t::SSH_FAILED_TAIL
        ));
        return Err(die(t::SSH_DIR_FAILED));
    }

    let mut stage = ship::Stage::new();
    let mut shipped = 0usize;
    let mut failed = 0usize;
    for archive in archives {
        if ship::ship_archive(run, &mut stage, archive) {
            shipped += 1;
        } else {
            failed += 1;
        }
    }

    if failed > 0 {
        if !run.publish() {
            warn(&format!("{}{}", t::METRICS_PUBLISH_FAILED_PREFIX, run.metrics_dir()));
        }
        let msg = format!(
            "{}{failed}{}{}{}{}",
            t::INCOMPLETE_PREFIX,
            t::INCOMPLETE_MID,
            archives.len(),
            t::INCOMPLETE_TAIL,
            run.dest_slash()
        );
        return Err(die(&msg));
    }

    if !run.record(shipped) {
        warn(&format!("{}{}", t::METRICS_RECORD_FAILED_PREFIX, run.metrics_dir()));
    }
    if !run.publish() {
        warn(&format!("{}{}", t::METRICS_PUBLISH_FAILED_PREFIX, run.metrics_dir()));
    }

    if run.encrypt {
        info(&format!(
            "{}{shipped}{}{}",
            t::COMPLETE_ENCRYPTED_PREFIX,
            t::COMPLETE_ENCRYPTED_SUFFIX,
            run.dest_slash()
        ));
    } else {
        warn(&format!(
            "{}{shipped}{}{}{}",
            t::COMPLETE_PLAINTEXT_PREFIX,
            t::COMPLETE_PLAINTEXT_SUFFIX,
            run.dest_slash(),
            t::COMPLETE_PLAINTEXT_OVERRIDE
        ));
    }
    Ok(())
}

fn dry_run(run: &Run, archives: &[String]) {
    println!("ssh {} mkdir -p '{}'", run.node, run.remote_dir());
    for archive in archives {
        if run.encrypt {
            println!(
                "gpg --batch --yes --symmetric --cipher-algo AES256 --passphrase-fd 3 -o {archive}.gpg {archive}{}",
                t::DRY_PASSPHRASE_NOTE
            );
            println!("rsync -avz {archive}.gpg {}:{}/", run.node, run.remote_dir());
        } else {
            println!("rsync -avz {archive} {}:{}/", run.node, run.remote_dir());
        }
    }
    if !run.encrypt {
        warn(t::DRY_PLAINTEXT_WARN);
    }
    info(t::DRY_RUN_DONE);
}
