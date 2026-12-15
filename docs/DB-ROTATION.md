# Database creation and rotation

`./cms db create <name>` and `./cms db rename <old> <new>` create and rename a PostgreSQL database inside the running `cms-database` container; `./cms db migrate` then applies the full migration history to whichever database is active (§6.5). All three are listed in `./cms help`.

The first two are implemented in bash: `cms` intercepts them in a shim and delegates to `scripts/__db_admin.sh`, which is the single authority for the container-side SQL, the authorisation policy and the exit codes, because the Rust TUI's `db` subcommand predates them. `db migrate` goes the other way — it is a real Rust verb (`backend/crates/cms-cli`) that runs `make cms-init` and `make prisma-sync` itself and then verifies the result.

Read this document together with [`DB-MIGRATION-CUTOVER-RUNBOOK.md`](DB-MIGRATION-CUTOVER-RUNBOOK.md). That runbook owns schema, roles, RLS and the migration history; this one owns the database *name* and which profile points at it. Neither duplicates the other.

## Contents

1. [What the two verbs do](#1-what-the-two-verbs-do)
2. [Safety properties](#2-safety-properties)
3. [Authorisation and dry run](#3-authorisation-and-dry-run)
4. [Preconditions](#4-preconditions)
5. [Rotation: rename the live database](#5-rotation-rename-the-live-database)
6. [Provisioning: create a sibling database](#6-provisioning-create-a-sibling-database)
   - [6.5 Migrate: apply the schema to the active database](#65-migrate-apply-the-schema-to-the-active-database)
7. [Pass criteria](#7-pass-criteria)
8. [When a step fails](#8-when-a-step-fails)
9. [Known gaps](#9-known-gaps)

## 1. What the two verbs do

| Verb | Invocation | Effect |
|---|---|---|
| `create` | `./cms db create <name> [--dry-run]` | `CREATE DATABASE "<name>" OWNER "<POSTGRES_USER>"` if it does not already exist. Idempotent: an existing database is reported and the command exits 0 without touching the server. |
| `rename` | `./cms db rename <old> <new> [--dry-run]` | `ALTER DATABASE "<old>" RENAME TO "<new>"`. |

Both verbs issue exactly one statement, and neither is a provisioning command or paired with a migration command. Both apply that statement in **single-user mode**: `cms-database` is stopped, a one-off container on the same volume applies it with implicit superuser powers, and `cms-database` is started again.

```
ALTER DATABASE "<old>" RENAME TO "<new>";
```

**WHY single-user mode.** `CREATE DATABASE` requires a superuser or `CREATEDB`; `ALTER DATABASE ... RENAME` requires the database owner or a superuser, and a non-superuser owner must additionally hold `CREATEDB`. Neither exists on this cluster: the only bootstrap superuser is `cmsuser` — the image runs `initdb --username=$POSTGRES_USER` — and migration `20260912000500_owner_hardening` demoted it to `NOCREATEDB`. `postgres --single` grants implicit superuser powers to a session that presents no credential, so both verbs work with no role left holding `CREATEDB` and nothing stored that could be stolen.

`OWNER` on `create` is load-bearing: in a fresh PostgreSQL 15 database `CREATE` on schema `public` is no longer granted to `PUBLIC`, so the application role must own the database to build its schema.

Database names must match `^[a-z_][a-z0-9_]{0,50}$` — lower-case letters, digits and underscore, no leading digit, 51 characters maximum. The allowlist is stricter than the server because the name is interpolated into SQL and into a database URI. `template0`, `template1`, `postgres` and `all` are rejected: renaming onto any of them would break the cluster.

`./cms db --help` is served by the Rust CLI, so it lists `init|reset|clean|sync|migrate` and not these two. The `__db_admin.sh` usage block is likewise not reachable with a clean exit through `./cms`: any malformed invocation prints it to stderr and exits 1. Read it directly instead:

```bash
bash scripts/__db_admin.sh --help
```

## 2. Safety properties

- **Neither verb deletes data.** `create` cannot overwrite an existing database — PostgreSQL has no `CREATE OR REPLACE DATABASE`, and the script checks existence before running. `rename` only moves a name; it does not touch rows, roles or schemas.
- **There is no drop verb.** `scripts/__db_admin.sh` does not implement `drop`. A drop cannot be undone and PostgreSQL has no `DROP DATABASE IF EXISTS`, so the capability is absent by design. Use `psql` directly if a drop is genuinely intended.
- **The authorisation gate is deliberately lighter than the destroy gate** that `db clean` / `db reset` use, which requires `CONFIRM_DB_DESTROY` and deletes every volume in the compose project. `CONFIRM_DB_ADMIN` guards a name change, not a deletion.
- **Both verbs are downtime.** The cluster is stopped for the length of the statement, so every service using this database loses its connection. `rename` no longer drops sessions one at a time — single-user mode has none to drop, and no `ALLOW_CONNECTIONS` state is left to undo — but `create` now stops the cluster as well, which the previous path did not. Schedule the window.
- **The container is always started again.** `restart_container` runs from an `EXIT` trap, so a failed statement, a refusal or a `log_die` still leaves `cms-database` running and accepting connections. A failure cannot strand the database down.
- **A rename refuses to overwrite.** If the target name already exists the command exits 1 with `target database "<new>" already exists — refusing to rename onto it`.

## 3. Authorisation and dry run

Two independent controls, quoted from `scripts/__db_admin.sh`.

**`CONFIRM_DB_ADMIN=yes` — authorise non-interactively.** From the script header: *"an explicit non-interactive authorisation (CONFIRM_DB_ADMIN=yes) or the literal word `yes` typed at a terminal."* And from its own usage block: *"authorise non-interactively (scripts/CI). On a terminal you are otherwise asked to type `yes`."*

The policy, in full:

- `CONFIRM_DB_ADMIN=yes` set in the environment → proceed, after logging that authorisation was used.
- Not set, and stdin is not a terminal (CI, an agent, a pipeline) → **refused, exit 1**. The refusal prints the exact re-run command. There is no interactive fallback on a non-TTY.
- Not set, and stdin is a terminal → prompted `Type "yes" to run: <action> : `. Only the literal word `yes` proceeds. Anything else, including an empty line, prints `Aborted. The database was not modified.` and exits 1.

**`--dry-run` — print the SQL and change nothing.** From the usage block: *"print the exact SQL and exit 0 without touching docker."* The dry-run branch returns before the container is inspected, so a dry run works with the stack stopped and exits 0. It is not an authorisation bypass and does not consume `CONFIRM_DB_ADMIN`.

Dry-run is the correct first command for any production rename:

```bash
./cms db rename cmsdb cmsdb_archive --dry-run
./cms db create cmsdb_evaluate --dry-run
```

Two cases do not reach the prompt, so a refused confirmation cannot be the cause:

- `create` on a database that already exists reports it and returns 0 before the gate.
- `rename` validates that the source exists and the target does not before the gate.

**Exit codes** (`scripts/__db_admin.sh`, header): `0` = done, or dry run printed; `1` = refused or failed. `cms` propagates the script's exit code unchanged.

## 4. Preconditions

1. Run every command below from the repository root; `cms` resolves `scripts/__db_admin.sh` by a relative path.
2. `./cms doctor` passes and `git status` shows the tree you intend to run against.
3. `./cms config sync` has run, so `.env` carries the current `POSTGRES_*`. The script prefers an already-exported `POSTGRES_*`, then the generated `.env` / `.env.core`, and finally reads the credentials back out of the container itself, so no credential literal lives in the script and a missing `.env` does not break it.
4. The `cms-database` container is running (`make core`). The script refuses to proceed if it is missing or stopped, and names `make core` in the error.
5. **Take a backup first: `./cms backup`.** Confirm the archive exists under `backups/db/`. Every recovery path below is a restore from that archive. If the backup fails, stop.
6. Know which `[db_<profile>]` sections name the database you are about to change:
   ```bash
   grep -n 'POSTGRES_DB' config.toml
   ```
   Its output is the authoritative work list for the repoint in §5.3. `POSTGRES_DB` is per-profile, so a deployment with N profiles needs N repoints.
7. Schedule a window. `rename` drops live sessions; `create` leaves an empty database that is not usable until §6.4 runs.

## 5. Rotation: rename the live database

Use this when the live database must be preserved under a new name and a fresh one takes its place — an archive, a rebuild target, a hand-off to a rebuilt schema.

### 5.1 Rename

```bash
./cms db rename cmsdb cmsdb_archive
```

On a terminal, type `yes` when prompted. From a script or an agent:

```bash
CONFIRM_DB_ADMIN=yes ./cms db rename cmsdb cmsdb_archive
```

`<old>` is briefly out of service and its sessions are dropped. The rename is then complete and the new name accepts connections again.

### 5.2 Read the report

After a successful rename the script reports which `[db_<profile>]` sections in `config.toml` still point at the old name. Treat that as a prompt, not as a complete audit — re-run the grep from §4.6 yourself and work from its output. If `config.toml` is missing or unreadable the script says it cannot determine the list and tells you to find it by hand.

### 5.3 Repoint every profile — required

**`rename` does not update `.env` or `config.toml`. Neither does `create`.** From the script's usage block: *"rename takes `<old>` out of service on its own … renaming does NOT update .env or config.toml — repoint the db_`<profile>` POSTGRES_DB yourself, then run: ./cms config sync".*

Edit every `[db_<profile>]` section whose `POSTGRES_DB` still names the old database:

```toml
[db_default]
POSTGRES_DB = "cmsdb_archive"    # was "cmsdb"
```

A commented-out profile such as the `[db_staging]` block in `config.toml.example` is not active and needs no edit. The profile that `ACTIVE_DATABASE` in `[core]` selects is the one that matters for the running stack, but every profile that names the old database will be projected into `.env` the next time it is selected.

### 5.4 Resync and redeploy

```bash
./cms config sync
```

`__config_sync.sh` projects the active profile — `[core] ACTIVE_DATABASE`, default `default` — into the core namespace and writes the `POSTGRES_*` values into `.env`. It fails loudly if `ACTIVE_DATABASE` names a profile that has no `POSTGRES_*` keys, rather than leaving `.env` describing the previous database.

Then restart the stacks so they pick up the new `.env` — `config sync` rewrites files and restarts nothing:

```bash
./cms deploy core
./cms deploy all      # when every stack must be recreated against the new database
```

### 5.5 Provision the replacement

Continue with §6 to create the database that now carries the workload.

### 5.6 If the repoint is skipped

Services come back configured with a database name that no longer exists and fail **at connect time with a generic error**. The failure names neither the old name nor the rename as its cause, which is why the repoint is a required step rather than a convenience. Recover by completing §5.3 and §5.4 — no data is lost; the data is under the new name.

## 6. Provisioning: create a sibling database

Use this to add a second database alongside the live one — an evaluation copy, a rehearsal target, a rebuild destination.

### 6.1 Create

```bash
./cms db create cmsdb_evaluate
```

Idempotent: re-running it reports that the database exists and exits 0.

### 6.2 Give it a profile

Add a `[db_<profile>]` section to `config.toml`, seeded from the commented `[db_staging]` block in `config.toml.example`, with `POSTGRES_DB` set to the new name and the same credentials as `[db_default]`:

```toml
[db_evaluate]
POSTGRES_HOST = "database"
POSTGRES_PORT = 5432
POSTGRES_PORT_EXTERNAL = 5432
POSTGRES_DB = "cmsdb_evaluate"
POSTGRES_USER = "cmsuser"
POSTGRES_PASSWORD = ""
POSTGRES_BACKUP_PASSWORD = ""
POSTGRES_HOST_AUTH_METHOD = "md5"
```

Leave the secrets empty — `./cms config sync` generates them.

### 6.3 Select the profile

```bash
./cms db use evaluate
```

This rewrites `[core] ACTIVE_DATABASE`, runs `./cms config sync`, and restacks whatever is currently running. It does not create a database and does not check that one exists: §6.1 must have run first. To go back, `./cms db use default`.

### 6.4 Apply the schema — required

**A created database is completely empty.** No tables, no migrations, no roles, no grants, and no row-level security. `db create` runs one statement and nothing else, and `scripts/__db_admin.sh` contains no migration invocation — the schema step is separate and must run before any service is pointed at the database.

`./cms db migrate` (§6.5) runs it for you. Underneath it is exactly this pair, in this order:

```bash
make cms-init
make prisma-sync
```

`make cms-init` runs `./cms db init`, which on a genuinely empty database applies the Rust core-schema migrations (26 tables, 5 enums, 5 domains, 46 CHECK constraints) and applies `scripts/__fix_db_schema.sql`. `make prisma-sync` bootstraps the two roles and then runs `prisma migrate deploy` plus the permission seed. The two migrations that enable and force RLS on every application table run inside that history, so **a database that skipped them is not hardened** and must not be exposed.

[`DB-MIGRATION-CUTOVER-RUNBOOK.md`](DB-MIGRATION-CUTOVER-RUNBOOK.md) §3 owns the detail of both steps, §4 the verification queries, §5 the failure handling. Do not treat §6.4 as optional: services pointed at an unmigrated database fail at connect time with a missing-relation error.

### 6.5 Migrate: apply the schema to the active database

`./cms db migrate` — also `make db-migrate`, or the **Migrate Database** row on the TUI Database page — runs §6.4 for you and then verifies the result. Its authority is the Rust `cms-db` binary (`backend/crates/cms-cli`).

It migrates the database `.env` describes: the active `[db_<profile>]` that `./cms db use <profile>` selects. It never writes `config.toml`, never creates or renames a database and never switches profiles. The full rotation flow is therefore:

```bash
./cms db create cmsdb_evaluate   # §6.1 — an empty database
./cms db use evaluate            # §6.3 — repoint, config sync, restack
./cms db migrate                 # §6.4 — schema, roles, RLS, permissions
```

`db use` has to come first: every step below reads `.env`.

To see what it would run without running it, ask for the plan — `make db-migrate` does not take `--dry-run`, the verb does:

```bash
./cms db migrate --dry-run
```

**Hard-fails**, each naming the command to run:

| Refused because | Run |
|---|---|
| `.env` missing, or `POSTGRES_PASSWORD` empty | `./cms config sync` |
| `cms-database` or `cms-log-service` not running | `make core` |
| active profile has no `[db_<name>]` section, or that section has no `POSTGRES_DB` | `./cms db use <profile>`, or add the key then `./cms config sync` |
| the database `.env` names does not exist | `./cms db create <name>`, then `./cms db use <profile>` |
| no terminal and no `CONFIRM_DB_MIGRATE=yes` | re-run with `CONFIRM_DB_MIGRATE=yes` |
| base schema absent, or a table missing enabled+forced RLS | fix the failing step above, then re-run |

**Handled on its own**, because both steps are idempotent: an empty database (`cms-init` applies the core-schema migrations), a partially built one (the P3005 baseline resolve), an already migrated one, the old `POSTGRES_*`-in-`[core]` layout and the new `[db_*]` layout, and any custom `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_PORT` — every step reads them from `.env`.

The verdict is the result, not the exit code: `to_regclass('public.contests')` must be true, and the §7.6 query must return nothing but `_prisma_migrations`. Anything else exits 1 and prints the gap.

## 7. Pass criteria

Run from the repository root. Substitute your own names for `cmsdb` / `cmsdb_archive`.

1. **The names resolved as intended.** Exactly one of the two exists, and it is the new one.
   ```bash
   docker exec cms-database psql -U cmsuser -d postgres -tAc \
     "SELECT datname FROM pg_database WHERE datname IN ('cmsdb','cmsdb_archive') ORDER BY datname;"
   ```
   Expected after a rename: a single row, `cmsdb_archive`.

2. **No profile still names the old database.**
   ```bash
   grep -n 'POSTGRES_DB' config.toml
   ```
   Expected: every active `[db_<profile>]` names the new database.

3. **`.env` agrees with `config.toml`.**
   ```bash
   grep '^POSTGRES_DB=' .env
   ```
   Expected: the new name. If this still shows the old one, `./cms config sync` did not run or selected a different profile.

4. **The renamed database accepts connections.**
   ```bash
   docker exec cms-database psql -U cmsuser -d cmsdb_archive -tAc "SELECT 1;"
   ```
   Expected: `1`. A refusal means `cms-database` did not come back up after the single-user step — check `docker logs cms-database`, then `docker start cms-database`.

5. **The schema and the migration history are present** — for a database that went through §6.4, or for the renamed archive that already carried it.
   ```bash
   docker exec cms-database psql -U cmsuser -d cmsdb_evaluate -tAc \
     "SELECT to_regclass('public.contests') IS NOT NULL,
             (SELECT count(*) FROM _prisma_migrations) > 0;"
   ```
   Expected: `t`, `t` — the base schema exists and the ledger holds applied migrations. A base-table *count* is deliberately not matched: every migration that adds a table moves it, so `scripts/__check_rls_coverage.sh` is the authority on how many there should be.

6. **RLS is enabled and forced on every application table** — the check that distinguishes a properly migrated database from an empty one.
   ```bash
   docker exec cms-database psql -U cmsuser -d cmsdb_evaluate -tAc \
     "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r'
        AND NOT (c.relrowsecurity AND c.relforcerowsecurity);"
   ```
   Expected: exactly one row, `_prisma_migrations`. Runbook §4.2 explains why the unscoped variant is misleading.

7. **Services and application.** `./cms status`, `./cms test`, `./cms doctor` pass. Log in to the admin panel and open a contest — a page that loads proves a real connection, which a container-status check does not.

8. **Backups still work.** `./cms backup` succeeds. Under forced RLS the dump runs as `cms_backup`, not as the owner; a `permission denied` here means the role bootstrap did not run on this database.

## 8. When a step fails

- **`REFUSED: 'create' mutates the database and there is no terminal to confirm on.`** — stdin was not a TTY, so the interactive prompt was unavailable. Re-run with `CONFIRM_DB_ADMIN=yes`. Do not work around this by piping `yes` into the command; the environment variable is the supported non-interactive path.
- **`Aborted. The database was not modified.`** — the terminal prompt was answered with something other than `yes`. Nothing ran. Re-run and type `yes`.
- **`invalid <label> '<name>' — database identifiers must match ^[a-z_][a-z0-9_]{0,50}$`** — the name contains an upper-case letter, a hyphen, or a dot, or is over 51 characters. PostgreSQL would fold some of these; the script refuses rather than rely on server-side folding.
- **`'<name>' is not a database — 'template0', 'template1', 'postgres' and 'all' are not valid targets`** — reserved name.
- **`source database "<old>" does not exist`** — the name is wrong, or it was already renamed. `./cms db use <profile>` and the `pg_database` query from §7.1 show what exists.
- **`target database "<new>" already exists — refusing to rename onto it`** — choose another target name. Postgres cannot rename onto an existing database.
- **`could not stop cms-database — nothing was changed.`** — the container could not be stopped, so the statement never ran. Nothing changed.
- **`ALTER DATABASE ... RENAME failed — see the single-user output above. cms-database was started again.`** — the statement failed inside single-user mode; the output above carries PostgreSQL's own error. The container has already been restarted, and the name is unchanged: the statement is atomic and no connection state was altered on the way.
- **`CREATE DATABASE failed — see the single-user output above. cms-database was started again.`** — the same, for `create`. Nothing was created unless the output above shows otherwise.
- **`could not read the image of 'cms-database' — is it present?`** — `docker inspect` could not report the image, so the one-off container cannot be built. Nothing was changed and the cluster was never stopped.
- **`cms-database is not reporting ready — check: docker logs cms-database`** — the cluster restarted but did not answer `pg_isready` within 30s. The data is intact; `docker logs cms-database` shows why it is slow or refusing.
- **`config.toml is missing or unreadable`** in the post-rename profile report — the script cannot enumerate the stale profiles. Use `grep -n 'POSTGRES_DB' config.toml` and complete §5.3 by hand.
- **Services fail to connect after a completed rename** — the repoint was skipped or `config sync` did not run. Verify §7.2 and §7.3, re-run `./cms config sync`, then `./cms deploy core`.

## 9. Known gaps

An operator must do these by hand. The tooling does not do them, and each one leaves the deployment broken if skipped.

1. **The repoint.** Neither verb writes `config.toml` or `.env`. Every `[db_<profile>]` naming the old database must be repointed and `./cms config sync` re-run. Until then the stack is configured with a name that no longer exists.
2. **The migrations.** `create` produces an empty database and nothing in `create` or `rename` applies a schema. `./cms db migrate` now runs the full `make cms-init` + `make prisma-sync` history — including the two RLS migrations — and verifies it (§6.5), but it is still a separate, required step rather than part of creating or renaming.
3. **The roles.** `cmsuser` and `cms_backup` are per-database. `make prisma-sync` creates them via `scripts/__apply_sql.sh --bootstrap-roles`; nothing in `create` or `rename` does.
4. **The redeploy.** `config sync` rewrites files; it does not restart anything. Services keep the old `POSTGRES_DB` until they are recreated.
5. **No drop.** There is no supported way to delete a database through `./cms`. Archive and rotate; remove by hand with `psql` only when the name is genuinely obsolete.
6. **`rename` drops live sessions.** There is no online, zero-disruption path here. The connection pools are terminated and error until the repoint and redeploy complete.
7. **The profile report reads `config.toml` only.** It cannot see a database that no profile points at, and it cannot detect a stale `POSTGRES_DB` that was never written as a plain quoted string. The grep in §4.6 is the manual cross-check.
8. **Discovery.** `./cms help` lists every db verb, and the Rust `./cms db --help` lists `init|reset|clean|sync|migrate`. Only `db create` and `db rename` stay out of the TUI, because `cms` intercepts them in the shim before it runs; their own usage block is read straight from `scripts/__db_admin.sh --help` (§1).
