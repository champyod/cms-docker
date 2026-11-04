# AGENTS.md — cms-docker

> Project rules for AI agents working in this checkout. Coordination first: read
> `coordination/PROTOCOL.md` and `coordination/BOARD.md` before editing anything.

The architecture, style, component, API, security, and comment source of truth is `CLAUDE.md` in
this same directory; read it first. This file adds only what `CLAUDE.md` does not own.

## Cross-agent coordination

This checkout is written by multiple agent CLIs. Every agent must:

1. Read `coordination/PROTOCOL.md` (board + chat rules) at session start.
2. Claim the files it will touch on `coordination/BOARD.md` **before** editing them.
3. Never edit a file another agent's row declares. Overlaps go to `coordination/chat/`.
4. Commit policy: quick `WIP:` commits while building, one logical full commit per epic
   (no WIP left), per the operator's decision of 2026-10-31 recorded in `coordination/PROTOCOL.md`.

## Authority

- `CLAUDE.md` is the architecture and pattern law of this codebase.
- `TODO-DEV.md` and `epics/` (hub root) are the durable backlog and decision record.
- The landing branch is `major/admin-panel`; nothing lands there unverified.

## Agent crew

Canonical user-global rules: `~/.agents/AGENTS.md`, with the crew, coding and git skills beside it.
Read-only roles survey and review; the builder is the only writer; the checker verifies on command
output, not self-reports. Claims live in `~/.agents/agent-hub/<workspace-slug>/CLAIMS.md`, outside
this repository.

## Git truth (verified 2026-12-01)

- Root checkout: branch `major/admin-panel`, tracking `origin/major/admin-panel`.
- No linked worktrees remain. The former `cms-backend-rust` and `cms-admin-navigation` checkouts
  are gone and their work lives on branches in this repository, so `git worktree list` is the only
  source for which checkouts exist.
- Branch prefixes: `feat/`, `fix/`, `docs/`, `chore/`. `WIP:` marks an in-progress checkpoint only.
- Commit message: `type(scope): subject` — imperative, lowercase after the colon, no trailing
  period (matches `git log`). Body only for a non-obvious why, a breaking change, or a migration.
- Work only inside the worktree named by the task. Read-only inspection may cross worktrees; writes
  never do. Never `rm -rf` a worktree — it can delete the shared `.git`.
- Re-verify with `git -C <path> worktree list` and `git -C <path> branch --show-current` before
  trusting this section.

## Comment rule

The global threshold in the coding-preferences skill applies: default none; one short WHY line only
when removing it would hide a defect a reader cannot infer; contract docs on public declarations
only; nothing inside function bodies. Section markers are not used for new code. New and edited
lines follow this rule even where older code does not; do not restyle untouched code.

## Gates

Report the command and its real output:

- `make lint` — shellcheck / hadolint / yamllint / compose config.
- `make preflight` — deployment preflight.
- `bun run build` in `admin-panel/` — TypeScript and Next.js build.

No evidence = not complete. Never stage unrelated dirty files.

## Local overlay

`AGENTS.local.md` is gitignored: absolute machine paths and personal notes only, never tracked.
