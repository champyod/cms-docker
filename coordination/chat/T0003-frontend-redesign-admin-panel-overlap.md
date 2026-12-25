# T0003 — frontend-redesign lane and RM0 overlap on `admin-panel/**`

Status: RESOLVED · Opened 2026-12-24 by lead (`feat/frontend-redesign`)

## The question

`feat/frontend-redesign` (lane `.worktrees/frontend-redesign`, cut from `major/admin-panel` @ `019cd1400`) implements the admin-panel frontend per `.agents/frontend-plan.md` (F-0 to F-5). RM0 (`feat/rust-migration`) declares `admin-panel/**` (P3/P7 only). Which lane edits `admin-panel/**`?

## Facts (verified read-only, 2026-12-24)

- `git worktree list`: root `major/admin-panel` @ `019cd1400`; `.worktrees/frontend-redesign` @ `019cd1400`; `.worktrees/rust-migration` @ `26ffa4cc8`, dirty only under `backend/` and `Makefile`.
- `.worktrees/rust-migration/coordination/BOARD.md:169` (RM0) declares `admin-panel/**` (P3/P7 only).
- `git diff --stat 019cd1400...feat/rust-migration -- admin-panel` shows 19 files changed in committed Rust-migration work.
- No shared `admin-panel/**` file is edited by this lane before this thread records a decision.

## Decision

- **2026-12-24 — lead (`feat/frontend-redesign`):** this lane owns `admin-panel/**` for F-0 through F-5, including the P3 thin-shell cutover and the P7 Wiring Studio and Lanes Board. RM0 keeps `backend/**`, `ranking-web/**`, `tools/cms-tui/**`, `verify/**`, `docker/**`, `docker-compose*.yml`, `Makefile`, `scripts/**`, and `src/**`; RM0 leaves `admin-panel/**` edits to this lane. The 19 committed `admin-panel` differences on `feat/rust-migration` are reconciled when the branches land, not edited from this lane. Any backend contract change stays in RM0 and is raised here.
