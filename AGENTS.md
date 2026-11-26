# AGENTS.md — CMS Docker (major/admin-panel checkout)

> Project rules for AI agents working in this checkout. Coordination first: read
> `coordination/PROTOCOL.md` and `coordination/BOARD.md` before editing anything.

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

## Design authority — read this before changing any UI

- `admin-panel/DESIGN.md` holds the owner's design decisions and **nothing else**. It starts
  empty, and a row appears only when he chose it, from a rendered comparison, with the value and
  the date recorded.
- **Existing frontend code is never design evidence.** A component that already does something is
  not a reason to decide it. It is a reason to check whether it followed a decision, and to mark
  it undocumented if it did not.
- **No design an agent authored carries authority.** `admin-panel/DESIGN-NO-WEIGHT-agent-rules.md`
  is the previous rule file, kept so a rejected idea is not retried; it binds nothing and may not
  be cited as law.
- Every visual property is his call, one topic at a time, never bundled: colour, type, shape,
  elevation, density, state, motion, and then the shell, each page's contents, card design, layout
  and placement, and the secondary surfaces (dialog, tooltip, overflow, feedback, selection).
- A topic is decided from a **rendered light and dark comparison of the real field**, never from
  prose, a swatch list, or an argument. An agent's measured worry never outranks his selected
  artefact.
- Code follows a decision; it never leads one. A decided topic reaches the code as its own step
  with a gate that is proved to fail.
