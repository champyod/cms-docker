//! The verdict half of `db migrate`'s verify: the script's three probes in order, its four sentences
//! byte for byte, and the exit code each refusal carries.

use std::io::Write;
use std::path::Path;
use std::process::ExitCode;

use crate::dotenv;

/// The repository owns the migration history; the applied ledger must cover it.
const REPO_MIGRATIONS_DIR: &str = "admin-panel/prisma/migrations";
/// Prisma's own migration ledger, the one table the RLS probe exempts.
const RLS_EXEMPT_TABLE: &str = "_prisma_migrations";

/// The script's `to_regclass('public.contests')` marker probe and its applied-ledger count.
pub const MARKER_QUERY: &str = "SELECT (to_regclass('public.contests') IS NOT NULL) \
AND ((SELECT count(*) FROM _prisma_migrations) > 0)";
pub const APPLIED_QUERY: &str =
    "SELECT count(*) FROM _prisma_migrations WHERE rolled_back_at IS NULL";
pub const RLS_QUERY: &str = "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace \
WHERE n.nspname='public' AND c.relkind='r' \
AND NOT (c.relrowsecurity AND c.relforcerowsecurity) \
ORDER BY c.relname";

/// The facts outside the database the verdict rests on.
pub struct Repo {
    /// Directories directly inside `admin-panel/prisma/migrations`; `None` when the directory is absent.
    pub migrations: Option<usize>,
    /// The active database's name, quoted in every refusal the script worded as `"${DB_NAME}"`.
    pub database: String,
}

impl Repo {
    /// The tree `db migrate` runs in, read the way the script read it.
    pub fn on_disk() -> Self {
        let directory = Path::new(REPO_MIGRATIONS_DIR);
        let migrations = directory
            .is_dir()
            .then(|| count_directories(directory))
            .flatten();
        let text = std::fs::read_to_string(".env").unwrap_or_default();
        Self {
            migrations,
            database: dotenv::value_or(&text, "POSTGRES_DB", "cmsdb"),
        }
    }
}

/// The three read-only questions the verdict is made of, in the script's order. `Err` is a probe that
/// could not answer; the verdict for it is the script's, which ignores probe 1's and 2's failures.
pub trait Probes {
    fn marker(&mut self) -> Result<String, String>;
    fn applied(&mut self) -> Result<String, String>;
    fn rls(&mut self) -> Result<String, String>;
}

/// What the verify step answers: the sentence without its `[INFO]`/`[FAIL]` tag, and the exit code.
#[derive(Debug, PartialEq, Eq)]
pub struct Verdict {
    pub message: String,
    pub exit: u8,
}

/// Runs the verify half and prints the script's verdicts: `[INFO]` on stdout, `[FAIL]` on stderr, and 0
/// only when the run got past every probe.
pub fn verify(probes: &mut dyn Probes, repo: &Repo) -> ExitCode {
    print_line("\n== [verify] ==\n");
    let verdicts = check(probes, repo);
    for verdict in &verdicts {
        let tag = if verdict.exit == 0 { "INFO" } else { "FAIL" };
        let line = format!("[{tag}] {}\n", verdict.message);
        if verdict.exit == 0 {
            print_line(&line);
        } else {
            eprint_line(&line);
        }
    }
    ExitCode::from(verdicts.last().map_or(0, |verdict| verdict.exit))
}

/// Runs the probes in the script's order and stops where its `exit 1` stopped: a wrong marker, a short
/// history, then the RLS state. Probe 1's and probe 2's errors are swallowed as its `|| true` did.
pub fn check(probes: &mut dyn Probes, repo: &Repo) -> Vec<Verdict> {
    let name = &repo.database;
    let marker = probes.marker().unwrap_or_default();
    if compact(&marker) != "t" {
        return vec![Verdict {
            message: format!(
                "\"{name}\" is missing the base schema marker or has no applied Prisma migrations \
                 recorded in _prisma_migrations. Re-run 'make prisma-sync' and inspect its output."
            ),
            exit: 1,
        }];
    }
    if let Some(verdict) = history_verdict(probes, repo) {
        return vec![verdict];
    }
    vec![rls_verdict(probes, name)]
}

/// The short-history refusal: an outdated copy of `prisma/migrations` applies fewer migrations than the
/// repository holds and still passes the marker check.
fn history_verdict(probes: &mut dyn Probes, repo: &Repo) -> Option<Verdict> {
    let expected = repo.migrations?;
    let answer = probes.applied().unwrap_or_default();
    let count = answer.trim().parse::<usize>().ok();
    if count.is_some_and(|count| count >= expected) {
        return None;
    }
    Some(Verdict {
        message: format!(
            "\"{}\" records {} applied migration(s) but the repository holds {expected} — Prisma ran \
             some other history (an outdated copy), so the newest migrations never applied. Re-run \
             'make prisma-sync' with the repository mounted.",
            repo.database,
            count.unwrap_or(0)
        ),
        exit: 1,
    })
}

/// The RLS verdict over an answer the script read with `docker_exec_db`'s `tr` mapping: names one per
/// line, `_prisma_migrations` alone when it is the only exemption, nothing when every table is covered.
fn rls_verdict(probes: &mut dyn Probes, name: &str) -> Verdict {
    let answer = match probes.rls() {
        Ok(answer) => answer,
        Err(error) => {
            return Verdict {
                message: format!("could not read the RLS state of \"{name}\" (postgres: {error})"),
                exit: 1,
            };
        }
    };
    let listed = answer.trim_end_matches('\n');
    let compact: String = listed
        .chars()
        .filter(|word| !word.is_whitespace())
        .collect();
    if compact.is_empty() || compact == RLS_EXEMPT_TABLE {
        return Verdict {
            message: format!(
                "RLS is enabled and forced on every application table (only {RLS_EXEMPT_TABLE} exempt)."
            ),
            exit: 0,
        };
    }
    Verdict {
        message: format!(
            "RLS gap in \"{name}\" — table(s) missing enabled+forced row-level security (only \
             {RLS_EXEMPT_TABLE} may be exempt): {}",
            listed.lines().collect::<Vec<&str>>().join(" ")
        ),
        exit: 1,
    }
}

fn compact(raw: &str) -> String {
    raw.chars()
        .filter(|character| !character.is_whitespace())
        .collect()
}

fn count_directories(directory: &Path) -> Option<usize> {
    let entries = std::fs::read_dir(directory).ok()?;
    Some(
        entries
            .filter_map(Result::ok)
            .filter(|entry| entry.path().is_dir())
            .count(),
    )
}

fn print_line(line: &str) {
    let mut out = std::io::stdout();
    let _ = out.write_all(line.as_bytes()).and_then(|()| out.flush());
}

fn eprint_line(line: &str) {
    let _ = std::io::stderr().write_all(line.as_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Scripted {
        marker: Result<String, String>,
        applied: Result<String, String>,
        rls: Result<String, String>,
    }

    impl Scripted {
        fn new(marker: &str, applied: &str, rls: Result<&str, &str>) -> Self {
            Self {
                marker: Ok(marker.to_owned()),
                applied: Ok(applied.to_owned()),
                rls: rls.map(str::to_owned).map_err(str::to_owned),
            }
        }
    }

    impl Probes for Scripted {
        fn marker(&mut self) -> Result<String, String> {
            self.marker.clone()
        }
        fn applied(&mut self) -> Result<String, String> {
            self.applied.clone()
        }
        fn rls(&mut self) -> Result<String, String> {
            self.rls.clone()
        }
    }

    fn repo() -> Repo {
        Repo {
            migrations: Some(73),
            database: "cmsdb".to_owned(),
        }
    }

    #[test]
    fn a_missing_marker_refuses_with_the_scripts_sentence() {
        let mut probes = Scripted::new("f", "73", Ok("_prisma_migrations"));
        let path = check(&mut probes, &repo());
        assert_eq!(path.len(), 1);
        assert_eq!(path[0].exit, 1);
        assert_eq!(
            path[0].message,
            "\"cmsdb\" is missing the base schema marker or has no applied Prisma migrations \
             recorded in _prisma_migrations. Re-run 'make prisma-sync' and inspect its output."
        );
    }

    #[test]
    fn a_short_history_refuses_with_the_scripts_sentence() {
        let mut probes = Scripted::new("t", "70", Ok("_prisma_migrations"));
        let path = check(&mut probes, &repo());
        assert_eq!(path.len(), 1);
        assert_eq!(path[0].exit, 1);
        assert_eq!(
            path[0].message,
            "\"cmsdb\" records 70 applied migration(s) but the repository holds 73 — Prisma ran \
             some other history (an outdated copy), so the newest migrations never applied. Re-run \
             'make prisma-sync' with the repository mounted."
        );
    }

    #[test]
    fn an_applied_count_that_is_not_a_number_reads_as_zero() {
        let mut probes = Scripted::new("t", "not-a-number", Ok("_prisma_migrations"));
        let path = check(&mut probes, &repo());
        assert_eq!(path[0].exit, 1);
        assert!(
            path[0].message.contains("records 0 applied migration(s)"),
            "{}",
            path[0].message
        );
    }

    #[test]
    fn a_quiet_rls_answer_reports_the_info_line() {
        let mut probes = Scripted::new("t", "73", Ok(""));
        let path = check(&mut probes, &repo());
        assert_eq!(path[0].exit, 0);
        assert_eq!(
            path[0].message,
            "RLS is enabled and forced on every application table (only _prisma_migrations exempt)."
        );
    }

    #[test]
    fn the_exempt_ledger_alone_reports_the_info_line() {
        let mut probes = Scripted::new("t", "73", Ok("_prisma_migrations\n"));
        let path = check(&mut probes, &repo());
        assert_eq!(path[0].exit, 0);
    }

    #[test]
    fn a_table_list_refuses_as_a_rls_gap_with_the_names_space_joined() {
        let mut probes = Scripted::new("t", "73", Ok("contests\nusers\n"));
        let path = check(&mut probes, &repo());
        assert_eq!(path[0].exit, 1);
        assert_eq!(
            path[0].message,
            "RLS gap in \"cmsdb\" — table(s) missing enabled+forced row-level security (only \
             _prisma_migrations may be exempt): contests users"
        );
    }

    #[test]
    fn a_query_error_takes_the_could_not_read_sentence() {
        let mut probes = Scripted::new("t", "73", Err("connection refused"));
        let path = check(&mut probes, &repo());
        assert_eq!(path[0].exit, 1);
        assert_eq!(
            path[0].message,
            "could not read the RLS state of \"cmsdb\" (postgres: connection refused)"
        );
    }

    #[test]
    fn a_marker_error_reads_as_a_missing_marker_the_way_the_scripts_or_true_did() {
        let mut probes = Scripted::new("t", "73", Ok("_prisma_migrations"));
        probes.marker = Err("connection refused".to_owned());
        let path = check(&mut probes, &repo());
        assert_eq!(path[0].exit, 1);
        assert!(
            path[0]
                .message
                .contains("is missing the base schema marker"),
            "{}",
            path[0].message
        );
    }

    #[test]
    fn no_repository_history_skips_the_short_history_probe() {
        let mut probes = Scripted::new("t", "0", Ok("_prisma_migrations"));
        let mut bare = repo();
        bare.migrations = None;
        let path = check(&mut probes, &bare);
        assert_eq!(path[0].exit, 0);
    }
}
