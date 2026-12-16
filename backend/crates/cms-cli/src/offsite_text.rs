//! The bytes the offsite sync script printed. Every line is the script's own text; the two that
//! named the script (`Usage:` and the `OFFSITE_ALLOW_PLAINTEXT=1` example) say what the operator types
//! now, `./cms backup offsite`.

/// `usage()` — one approved difference: the first line names `./cms backup offsite <mode>` where the
/// script printed `Usage: <script> <mode>`.
pub const USAGE: &str = "\
Usage: ./cms backup offsite <mode>

Modes:
  --dry-run    Print the commands without executing them (default)
  --apply      Encrypt, verify and sync the archives to the remote node

Environment (.env [infra] section):
  OFFSITE_TAILNET_NODE     Remote Tailscale IP (REQUIRED - no default)
  OFFSITE_REMOTE_PATH      Remote destination path (REQUIRED - no default)
  OFFSITE_ENCRYPT_KEY      GPG symmetric passphrase (REQUIRED for --apply)
  OFFSITE_ALLOW_PLAINTEXT  Set to 1 to ship UNENCRYPTED archives on purpose

Behavior:
  - Syncs the newest backups/*.tar.gz files to $OFFSITE_TAILNET_NODE
  - Destination: $OFFSITE_REMOTE_PATH/$DATE_STAMP/
  - Every archive is encrypted with gpg --symmetric (AES256) and then PROVEN encrypted
    before it is sent: gpg must read it as symmetric ciphertext, the archive's own gzip
    header must be gone, and the key must decrypt it back byte for byte
  - The passphrase reaches gpg through a file descriptor, never through argv
  - With no OFFSITE_ENCRYPT_KEY and no override the run fails: nothing is shipped
  - A failed encryption, verification or rsync makes the run exit non-zero and the run
    records no offsite success
  - Dry-run prints the commands without executing them (it still refuses without a key)
";

pub const UNKNOWN_OPTION: &str = "unknown option: ";
pub const UNKNOWN_OPTION_TAIL: &str = " — see --help";
pub const BAD_PLAINTEXT_FLAG: &str = "OFFSITE_ALLOW_PLAINTEXT must be 1 or 0 — got '";
pub const KEY_AND_OVERRIDE: &str = "OFFSITE_ALLOW_PLAINTEXT=1 is set but OFFSITE_ENCRYPT_KEY is also configured — shipping ENCRYPTED archives; the override changes nothing while a key exists";
pub const BANNER_RULE: &str = "===========================================================";
pub const BANNER_LINES: [&str; 5] = [
    "OFFSITE_ALLOW_PLAINTEXT=1 — the archives will be copied to",
    "Anyone who can read that host, that filesystem or the",
    "ssh path between them can read the whole database.",
    "This run records cms_offsite_last_ship_encrypted 0.",
    "Unset OFFSITE_ALLOW_PLAINTEXT to restore the refusal.",
];
pub const PLAINTEXT_OVERRIDE_ON: &str =
    "plaintext override enabled — shipping unencrypted archives (OFFSITE_ALLOW_PLAINTEXT=1)";
pub const NO_KEY_LINE_1: &str =
    "A backup that leaves this host unencrypted is readable by anyone who reaches the";
pub const NO_KEY_LINE_2: &str =
    "remote node or the path to it, and nothing in this run would have said so.";
pub const NO_KEY_LINE_3: &str =
    "Fix: set OFFSITE_ENCRYPT_KEY in config.toml [infra] (openssl rand -hex 32) and";
pub const NO_KEY_LINE_4: &str = "     run './cms config sync', or export it for this run only.";
pub const NO_KEY_LINE_5: &str = "To ship unencrypted on purpose, for this run only:";
/// One approved difference: the script's line named `bash the offsite sync script --apply`.
pub const NO_KEY_EXAMPLE: &str = "     OFFSITE_ALLOW_PLAINTEXT=1 ./cms backup offsite --apply";
pub const REFUSE_PLAINTEXT: &str =
    "refusing to ship a plaintext backup — OFFSITE_ENCRYPT_KEY is empty and OFFSITE_ALLOW_PLAINTEXT is not set";
pub const NODE_MISSING: &str = "OFFSITE_TAILNET_NODE not set in .env [infra] — no default";
pub const REMOTE_PATH_MISSING: &str = "OFFSITE_REMOTE_PATH not set in .env [infra] — no default";
pub const BACKUP_DIR_MISSING: &str = "backup dir not found: ";
pub const NO_ARCHIVES_PREFIX: &str = "no backup archives (*.tar.gz) found in ";
pub const AUDIT_SHIPPED: &str = "shipping the audit-log archive too: ";
pub const AUDIT_MISSING_PREFIX: &str = "no audit-log archive in ";
pub const AUDIT_MISSING_SUFFIX: &str =
    "/db — this offsite copy will not carry the audit trail";
pub const NO_GPG: &str =
    "OFFSITE_ENCRYPT_KEY is set but gpg is not installed — refusing to ship a plaintext backup instead";
pub const VERIFY_EMPTY: &str = "verification: ";
pub const VERIFY_EMPTY_TAIL: &str = " is missing or empty";
pub const VERIFY_GZIP_TAIL: &str =
    " still begins with the gzip header of the archive — it is a copy, not ciphertext";
pub const VERIFY_NOT_SYMKEY_TAIL: &str = " does not read as gpg symmetric ciphertext";
pub const VERIFY_DECRYPT_HEAD: &str = " does not decrypt to the bytes of ";
pub const VERIFY_DECRYPT_TAIL: &str = " with OFFSITE_ENCRYPT_KEY";
pub const VERIFY_OK_HEAD: &str = "verified: ";
pub const VERIFY_OK_MID: &str = " is gpg AES256 ciphertext and decrypts to ";
pub const ENCRYPT_FAILED_PREFIX: &str = "encryption failed for ";
pub const ENCRYPT_FAILED_SUFFIX: &str = " — nothing was sent for it";
pub const REFUSE_SEND_PREFIX: &str = "refusing to send ";
pub const REFUSE_SEND_SUFFIX: &str = ": the encrypted copy did not verify";
pub const RSYNC_FAILED_PREFIX: &str = "rsync failed for ";
pub const RSYNC_FAILED_MID: &str = " → ";
pub const RSYNC_FAILED_STATUS_PREFIX: &str = " (status ";
pub const SSH_FAILED_PREFIX: &str = "could not create ";
pub const SSH_FAILED_MID: &str = " on ";
pub const SSH_FAILED_STATUS_PREFIX: &str = " (ssh status ";
pub const SSH_FAILED_TAIL: &str = ")";
pub const SSH_DIR_FAILED: &str =
    "offsite sync failed — the remote directory does not exist, so no archive was sent";
pub const METRICS_PUBLISH_FAILED_PREFIX: &str =
    "could not publish the backup metrics under ";
pub const METRICS_RECORD_FAILED_PREFIX: &str =
    "could not record the offsite success under ";
pub const INCOMPLETE_PREFIX: &str = "offsite sync INCOMPLETE — ";
pub const INCOMPLETE_MID: &str = " of ";
pub const INCOMPLETE_TAIL: &str = " archive(s) did not reach ";
pub const COMPLETE_ENCRYPTED_PREFIX: &str = "Offsite sync complete (";
pub const COMPLETE_ENCRYPTED_SUFFIX: &str = " encrypted archive(s)) → ";
pub const COMPLETE_PLAINTEXT_PREFIX: &str = "Offsite sync complete (";
pub const COMPLETE_PLAINTEXT_SUFFIX: &str =
    " PLAINTEXT archive(s)) → ";
pub const COMPLETE_PLAINTEXT_OVERRIDE: &str = " — OFFSITE_ALLOW_PLAINTEXT=1 was set";
pub const DRY_PLAINTEXT_WARN: &str = "Dry run would ship PLAINTEXT archives — OFFSITE_ALLOW_PLAINTEXT=1 is set";
pub const DRY_RUN_DONE: &str = "Dry run — re-run with --apply to execute";
pub const DRY_PASSPHRASE_NOTE: &str = "   # passphrase arrives on fd 3, never in argv";
