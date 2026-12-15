//! `db migrate`'s step half and verify half, run here: `make cms-init` then `make prisma-sync` in
//! the deleted script's own framing (`steps`), then the same three read-only probes in the same
//! order with the same verdict sentences, over a TCP connection as the migrator role — `DATABASE_URL`,
//! else the loopback address `.env` publishes for it.

use std::process::ExitCode;

use postgres::{Client, NoTls};

use crate::dotenv;

mod steps;
mod verify;

pub use steps::run as run_steps;
pub use steps::{STEPS, failure};
pub use verify::{Probes, Repo, Verdict, check, verify};

/// The migrator-role connection: it opens at probe 1 and the same client answers the rest, so a
/// connection that fails at probe 1 reads as the script's swallowed `|| true` refusal.
pub struct Link {
    url: String,
    client: Option<Client>,
}

impl Link {
    fn open(url: String) -> Self {
        Self { url, client: None }
    }

    fn value(&mut self, sql: &str) -> Result<String, String> {
        let answer = self.column(sql)?;
        Ok(answer.lines().next().unwrap_or_default().to_owned())
    }

    fn column(&mut self, sql: &str) -> Result<String, String> {
        if self.client.is_none() {
            let client = Client::connect(&self.url, NoTls).map_err(|error| error.to_string())?;
            self.client = Some(client);
        }
        let Some(client) = self.client.as_mut() else {
            return Err("the connection was closed".to_owned());
        };
        let rows = client.query(sql, &[]).map_err(|error| error.to_string())?;
        let names: Vec<String> = rows.iter().map(|row| row.get(0)).collect();
        Ok(names.join("\n"))
    }
}

impl Probes for Link {
    fn marker(&mut self) -> Result<String, String> {
        self.value(verify::MARKER_QUERY)
    }

    fn applied(&mut self) -> Result<String, String> {
        self.value(verify::APPLIED_QUERY)
    }

    fn rls(&mut self) -> Result<String, String> {
        self.column(verify::RLS_QUERY)
    }
}

/// The verify step `cms-db migrate` runs after the two make steps, over `DATABASE_URL` or the
/// migrator role's address from `.env`. `None` when neither resolves, so the command reports the
/// refusal itself.
pub fn run_verify() -> Option<ExitCode> {
    let mut link = Link::open(address()?);
    let repo = Repo::on_disk();
    let answer = verify(&mut link, &repo);
    if answer == ExitCode::SUCCESS {
        print_tail(&repo.database);
    }
    Some(answer)
}

/// `DATABASE_URL` wins when set and non-empty; otherwise the migrator role on the published loopback
/// port — the credential `db sync`'s deploy uses, from `POSTGRES_MIGRATE_USER` and
/// `ADMIN_MIGRATE_PASSWORD`, with `dbaddr`'s `sslmode=disable` because every connect uses `NoTls`.
fn address() -> Option<String> {
    if let Some(url) = app_value("DATABASE_URL") {
        return Some(url);
    }
    let password = app_value("ADMIN_MIGRATE_PASSWORD")?;
    let migrator =
        app_value("POSTGRES_MIGRATE_USER").unwrap_or_else(|| "cms_platform_migrator".to_owned());
    let port = app_value("POSTGRES_PORT_EXTERNAL").unwrap_or_else(|| "5432".to_owned());
    let database = app_value("POSTGRES_DB").unwrap_or_else(|| "cmsdb".to_owned());
    let port: u16 = port.parse().ok().filter(|port| *port > 0)?;
    Some(format!(
        "postgresql://{}:{}@127.0.0.1:{port}/{}?sslmode=disable",
        encode(&migrator),
        encode(&password),
        encode(&database),
    ))
}

/// Percent-encode everything outside RFC 3986's unreserved set, as `dbaddr` does: a password carrying
/// `@`, `:`, `/`, `%` or a space cannot split the URL's authority or alter the credentials.
fn encode(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for byte in raw.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(char::from(byte));
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// The script's two closing lines after a passing verify, byte for byte: a blank line, the verified
/// notice, and the restart reminder.
fn print_tail(database: &str) {
    print!(
        "\n[INFO] \"{database}\" is migrated and verified.\n\
         [INFO] Services that already run still hold the previous connection until they restart: \
         ./cms deploy core\n"
    );
}

/// A value from the environment first, `.env` second, as the shell exports what it reads there.
fn app_value(name: &str) -> Option<String> {
    let text = std::fs::read_to_string(".env").unwrap_or_default();
    std::env::var(name)
        .ok()
        .filter(|value| !value.is_empty())
        .or_else(|| dotenv::value(&text, name).filter(|value| !value.is_empty()))
}
