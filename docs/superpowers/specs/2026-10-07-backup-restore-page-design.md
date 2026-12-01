# Backup & Restore Page — Design Spec

Date: 2026-10-07
Branch: `feat/admin-backup-advanced` (HEAD `781e44a7`)
Tree state at derivation: clean (`git status --short` empty after `781e44a7`).

## Goal

Replace the ad-hoc backup UI scattered across Maintenance with a single
**Backup & Restore** admin page that exposes four transfer modes plus
schedules, and reduces Maintenance to environment/policy knobs.

Non-goals: changes to `scripts/__backup.sh` pg_dump engine, new upload
protocol, live-docker dependency for planning, RBAC redesign, pinning/retention
policy changes (already deferred).

## Confirmed decisions (2026-10-07, question action)

1. One page, four mode tabs: **From File | To File | From Backup Dir | To Backup Dir**.
2. Both Backup-Dir tabs share a location switcher (fixed named list from config).
3. Schedules live as a fifth tab on this page, off Maintenance.
4. Maintenance keeps: env knobs, interval/retention fields, Discord webhook,
   manual backup trigger, policy notes. No backup/restore UI there.
5. **To File**: server runs the same selective dump, browser downloads the
   artifact. No server-side copy kept.
6. **From Backup Dir**: archive list of the selected location → preview
   (scratch) → promote.
7. All tables rendered as grids with row-click selection; selection feeds the
   same `--tables` contract as today.
8. Catalog = all tables except `monitor_targets` + `audit_log` (landed in
   `5f07d8ad`, including admins + RBAC grant tables with sensitivity notes).
9. **Restore confirmation**: one global popup with two buttons —
   **Apply Replace** (every selected table takes `overwrite`) and
   **Apply Append** (every selected table takes `merge`). The per-table
   strategy grid is replaced by this single choice; the strategy vocabulary
   (`merge|overwrite|skip`) and the per-table `ApplyStrategies` record the
   applier consumes are unchanged — the popup just resolves one strategy for
   all tables. `skip` remains reachable as a per-table default only where a
   table is absent from the archive.
10. **`backup_locations` home**: `config.toml` `[backup]` section, rendered
    into `.env` by `__config_sync.sh` as a single `BACKUP_LOCATIONS` JSON
    env var (the sync parser is fixed-section `key = value` bash — see
    Migration constraints).
11. **To File transport**: streaming GET route (`/api/backups/export?tables=…`)
    that pipes the dump to the browser; nothing is written to the backup
    tree.
12. **Schedule target**: `backup_schedules` gains a `locationId` column now
    (Prisma migration), defaulting to the `default` location id.

## Migration constraints (verified against the tree)

- `scripts/__config_sync.sh` parses `config.toml` with a pure-bash
  fixed-section parser (`__CORE_KEYS` … `__RPC_KEYS`, `key = value` only,
  no `[[array.of.tables]]`). A `[[backup.locations]]` array-of-tables cannot
  land as-is: either the parser learns arrays, or `config.toml` carries the
  location list as one JSON string value (`locations = "[{...}]"`) that the
  parser already handles. The JSON-string form is the minimal change.
- `scripts/__backup.sh` resolves its write root as
  `BACKUP_ROOT="${BACKUP_DIR:-${REPO_ROOT}/backups}"` and has no target
  argument. "To Backup Dir" needs a `--root <path>` argument (or an
  env override the script honors before sourcing `.env`) so a chosen
  location can be the write target; rotation knobs still apply per root.
- `cms-monitor` bind-mounts only `./backups:/app/backups`
  (docker-compose.yml:735-737) and the admin panel mounts `./:/repo-root`
  (docker-compose.admin.yml:39). A location whose path is outside the repo
  root needs an explicit bind mount in BOTH services before the monitor can
  write it and the panel can list it.
- The panel reads archives through `getBackupRoot()` → `process.env.BACKUP_DIR`
  with a repo-root fallback (`lib/backup-archives.ts:27-31`); multi-location
  listing resolves the chosen location's path through the same allowlist and
  realpath containment checks.

## Existing anchors (evidence)

- `admin-panel/src/app/[locale]/(authenticated)/maintenance/page.tsx` — current
  mount; defers to MAJOR's `MaintenanceClient` / `useMaintenanceController`.
- `admin-panel/src/app/actions/backups.ts` — archive listing from the single
  `BACKUP_DIR` (env `BACKUP_DIR`, default resolved by existing helper) +
  `triggerSelectiveBackup(tables, opts)`.
- `admin-panel/src/app/actions/restore.ts`, `restore-apply*.ts` — scratch
  preview → merge promote pipeline already permission-gated via
  `ensurePermission('backup:restore')`; surfaced today through the Maintenance
  `RestoreSection`.
- `admin-panel/src/app/actions/schedules.ts` — same gate family
  (`backup:schedule`, `backup:settle`, `backup:delete`); surfaced through
  `ScheduleSection`/`ScheduleRunsSection` on Maintenance.
- `admin-panel/prisma/schema.prisma:485-502` — `backup_runs` /
  `backup_schedules` models.
- Permission keys already in `src/lib/permission-registry.ts`:
  `backup:create`, `backup:list`, `backup:delete`, `backup:schedule`,
  `backup:settle`, `backup:restore`.
- `config/` has no backup-location list today; `.env.example`-style files were
  deleted in the major merge — env lives in `config.toml` per
  `docs/FORK-SUMMARY.md` / `Makefile` `make env`.

## Information architecture

New route: `admin-panel/src/app/[locale]/(authenticated)/backup-restore/page.tsx`
(new segment under `(authenticated)`).

```
Backup & Restore
├─ Tab: From File     → upload → contents grid (row select) → Restore
├─ Tab: To File       → tables grid (row select) → Save → browser download
├─ Tab: From Backup Dir (switcher ⇒ backup_locations entry) → archives grid → preview/promote
├─ Tab: To Backup Dir (switcher ⇒ backup_locations entry) → tables grid → Backup Now
└─ Tab: Schedules     → existing ScheduleSection + ScheduleRunsSection (moved)
```

Maintenance page keeps major's knobs only: backup policy / interval /
retention / count / size fields, Discord webhook, "trigger manual backup"
(which may deep-link into Backup & Restore for directory-state awareness).

## Component map

Moved:
- `BackupSelectionSection` (To Backup Dir body)
- `ArchiveBrowserSection` (From Backup Dir body)
- `RestoreSection` (From File target)
- `ScheduleSection`, `ScheduleRunsSection` (Schedules tab)
- Their hooks/helpers move with them.

Created:
- `BackupRestoreClient` — tab bar + DirLocationSwitcher + per-tab bodies.
- `DirLocationSwitcher` — renders the fixed named list from config.
- `ArchivePickTable` — archive row grid with preview/promote actions.
- `SaveToFileFlow` — selection summary + Save button → `/api/backups/export`.
- `SelectableGridTable` — shared row-click selection list (tables + archives).
- `SchedulesPanel` — tab wrapper around the moved schedule components.

## Permission matrix

| Key | From File | To File | From Backup Dir | To Backup Dir | Schedules |
|---|---|---|---|---|---|
| `backup:restore` | ✓ | | ✓ | | |
| `backup:create` | | ✓ | | ✓ | |
| `backup:list` | | | ✓ | | |
| `backup:delete` | | | ✓ | | |
| `backup:schedule` | | | | | ✓ |
| `backup:settle` | | | | | ✓ |

## Data / API shape

`backup_locations`: fixed named list in `config.toml` under a
`[backup]` section. `__config_sync.sh`'s parser handles `key = value`
only (no `[[array.of.tables]]`), so the list travels as one JSON
string value that the sync already round-trips:

```toml
[backup]
default_location = "default"
locations = '[{"id":"default","label":"Primary volume","path":"/var/backups/cms"},{"id":"secondary","label":"Offsite mirror","path":"/mnt/offsite/cms-backups"}]'
```

Sync renders it into `.env` as `BACKUP_LOCATIONS=<same JSON>`; the
panel parses the env var (no TOML parsing in Next).

Actions boundary: server actions stay the mutation surface; `To File` adds one
streaming GET route (`/api/backups/export?tables=…`) that pipes the dump to
the client and is deleted from the server filesystem after streaming.

## Edge cases

- Empty directory listing → explicit empty state per tab (no crash).
- Location id in switcher but path missing on disk → card-level error, other
  locations still work.
- Uploaded file fails TOC parse → "not a CMS backup archive", no restore.
- Archive with overlapping live data → preview diff shows collisions; promote
  blocked unless the user confirms merge.
- Schedule visible across modes: a scheduled run always records its target
  location id in `backup_runs` (already implicit; surface it in the UI).

## Migration plan

1. Land this spec (no code).
2. Introduce `BackupRestoreClient` + route; mount the four moved sections
   behind tabs (behavior unchanged).
3. Add `DirLocationSwitcher` fed from a temporary `BACKUP_LOCATIONS` env JSON
   while the `[backup]` config section lands.
4. Move Schedules off Maintenance; delete the old maintenance sections.
5. Add `/api/backups/export` (To File) and archive-pick preview entry.
6. Reduce Maintenance to knobs + trigger deep-link.

## Open questions

None — all resolved by the confirmed decisions above (2026-10-07).
