//! Owns the schema: applies the ordered migration set to a database and records what ran.
//! The panel's Prisma migrations need `admins`, so this set has to come first, not after Python.

use postgres::{Client, NoTls};

const MIGRATIONS: &[(&str, &str)] = &[
    (
        "0001_core_admins",
        include_str!("../migrations/0001_core_admins.sql"),
    ),
    (
        "0002_python_tables",
        include_str!("../migrations/0002_python_tables.sql"),
    ),
];

fn ensure_bookkeeping(client: &mut Client) -> Result<(), postgres::Error> {
    client.batch_execute(
        "CREATE TABLE IF NOT EXISTS _cms_migrations (
             version TEXT PRIMARY KEY,
             applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
         )",
    )
}

fn applied(client: &mut Client, version: &str) -> Result<bool, postgres::Error> {
    let rows = client.query("SELECT 1 FROM _cms_migrations WHERE version = $1", &[&version])?;
    Ok(!rows.is_empty())
}

fn apply(client: &mut Client, version: &str, sql: &str) -> Result<(), postgres::Error> {
    let mut tx = client.transaction()?;
    tx.batch_execute(sql)?;
    tx.execute("INSERT INTO _cms_migrations (version) VALUES ($1)", &[&version])?;
    tx.commit()
}

fn main() {
    let url = match std::env::var("DATABASE_URL") {
        Ok(url) => url,
        Err(_) => {
            eprintln!("cms-migrate: DATABASE_URL is not set");
            std::process::exit(2);
        }
    };
    let mut client = match Client::connect(&url, NoTls) {
        Ok(client) => client,
        Err(error) => {
            eprintln!("cms-migrate: cannot connect: {error}");
            std::process::exit(2);
        }
    };
    if let Err(error) = ensure_bookkeeping(&mut client) {
        eprintln!("cms-migrate: cannot create the bookkeeping table: {error}");
        std::process::exit(1);
    }
    let mut ran = 0;
    for (version, sql) in MIGRATIONS {
        match applied(&mut client, version) {
            Ok(true) => continue,
            Ok(false) => {}
            Err(error) => {
                eprintln!("cms-migrate: cannot read the bookkeeping table: {error}");
                std::process::exit(1);
            }
        }
        if let Err(error) = apply(&mut client, version, sql) {
            eprintln!("cms-migrate: {version} failed: {error}");
            std::process::exit(1);
        }
        println!("cms-migrate: applied {version}");
        ran += 1;
    }
    println!("cms-migrate: {ran} migration(s) applied, {} known", MIGRATIONS.len());
}
