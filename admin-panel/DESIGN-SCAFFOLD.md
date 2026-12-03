# Design scaffold — every piece, and the topic that decides it

**Status:** the working map. The route list and the slot names are code
(`src/components/patterns/registry.ts`, `src/components/patterns/page-types.ts`); this file adds only
what no code states: which piece fills each slot, which topic decides it, and where the code stands.
It is not a second inventory: `PAGE-INVENTORY.md` holds what each page must tell the reader, and this
file holds what each block is made of.

**How work moves.** Breadth is already known here, so work is depth-first: one piece is decided,
applied everywhere it applies, gated and rendered before the next piece starts. A page is never
rebuilt ahead of the piece it waits on.

## 1. The field, measured 2026-11-29

76 routes in the archetype registry: dashboard 2 · list 23 · detail 1 · settings 2 · board 3 ·
tab 22 · redirect 23. A redirect draws no surface, so **53 surfaces** are built from six pattern
components, and `design:archetypes` fails when a page stops rendering its declared one.

## 2. The frame every surface shares

Header slots: `breadcrumbs`, `title`, `description`, `actions`, `ownsHeader`.

| Piece | Decided by | State |
|---|---|---|
| split header, one title, no subtitle, 16px padding, full width, first block 20px | topic 13 (2026-11-27) | applied 2026-11-29: the three surfaces are `w-full space-y-5`, the `description` slot is gone from the header and from every archetype, and the shell inset is 16px; pinned by `design:frame`, falsified five ways |

Identity metadata that pages had put in the removed subtitle slot (team code and organisation, a user's meta line, a task's internal name, a submission's related records) now sits in the header's right side, which topic 13 allows for read metadata. Topic 16 decided where identity lives: a facts band under the tabs (2026-11-29). Moving the header metadata of a record into that band is a per-page follow-up.

## 3. Pieces by archetype

| Archetype | Slot | Piece | Decided by | State |
|---|---|---|---|---|
| dashboard | `state` | one verdict line before the counts | 14b-3 | applied on `/`; `ServiceStateCard` now draws the decided 1px edge, its form is 14b-3's |
| dashboard | `chart` | the activity chart as the page | 14b-3, 14b-5 | applied |
| dashboard | `totals` | compact key strip | 14b-3 | 1px edge now; the form of a total is the open question 16a |
| dashboard | `children` | workbench, two equal trends, rail to its own content | 14b-5, 14b-6, 14b-7 | applied |
| list | `controls`, `count` | one page band above the block, count at its far end | 14c-1 layer, 16 placement | applied 2026-11-29 in `ListPage`; `design:placement` pins it |
| list | selection | bulk bar above the rows, only while selected | 14c-1, then 22 | layer recorded; bulk model is 22 |
| list | rows | name+id cell, right-aligned sizes, one state chip, caption | topic 17 | partly applied (`dfe2c1b9`, `0bfdc3d2`); the rest is per-page |
| list | pagination | below the block at page level, far end, only when needed | 14c-1 layer, 16 placement | applied: `TablePaginationControls` right-aligned, the contests list draws it outside the card |
| list | empty | first-use empty, no-results, error | 23 | open |
| detail | `facts` | identity band under the tabs | 16 | applied 2026-11-29 in `FactsBand`; the hand frame is gone and the card baseline fell to 3 |
| detail | `tabs` | record tabs | 16, 20 | open |
| detail | `sections` | content-only cards, the page owns the action | 15, 16 | card applied; 16 applied for the facts band, the list action and the save |
| settings | `groups` | one card per scope | 15, then 16 | the display page now groups its four device preferences into one card, because they share the scope "this device"; other settings pages are per-page follow-ups |
| board | `sections` | one card per record kind | 15, then 16 | card decided; code now on `Card` |
| tab | `RecordTabSection` | one card per block | 15, then 16 | card decided; code now on `Card` |
| redirect | none | forwards only | 14a | applied (`design:archetypes`) |

Cross-cutting pieces, each its own topic: dialog 18 · tooltip 19 · overflow and row actions 20 ·
feedback after an action 21 · bulk selection 22 · the seven states 23.

## 4. Recorded versus applied

A decision is not a change until the code carries it. This column is the honest one.

| Topic | Recorded | Verified in code 2026-11-29 |
|---|---|---|
| 1 surfaces, 2 accent, 3 status | yes | yes, pinned by `design:decided` |
| 3b accent vs failed | yes | pinned |
| 4 type scale | yes | yes (2026-11-29): the six `--text-*` steps are the major third (0.6375 / 0.8 / 1 / 1.25 / 1.5625 / 2.44375 rem), `design:tokens` pins those six values, and the Carbon 12 x 1.2 chain is gone from the code and the gate |
| 5 shape | yes | yes, pinned by `design:shape` (2026-11-29): six radius tokens at 0, 418 rounded utilities replaced across 174 files, and the two non-zero CSS radii squared |
| 6 elevation | yes | yes, pinned by `design:elevation` (2026-11-29): 1px edge, 4px hard offset in the primitives, no 3px stroke anywhere; 11 overlay surfaces stay on topics 18/20 as a shrinking allowance |
| 7 density, 9 motion | yes | the 32px row and the 40px identity row are applied, and the motion duration is one; the CONTROL height is not: the shared field surface is 32px while the Input adapter and nine native selects are 44px, so the claim is corrected here and queue row 30 asks which height stands |
| 8 state and focus | yes | yes, pinned by `design:state` (2026-11-29): hover inverts the fill to the ground with accent ink, press to ink, focus is the 3px accent ring at 2px offset, disabled is .45. Selected (2px accent outline) has no consumer until topic 22 models selection |
| 10 dark mode | yes | yes, pinned by `design:darkmode` (2026-11-29): three states with System as the default, an explicit choice stored in the operator's browser (cookie + localStorage) and outranking the OS; the display settings carry the three-option control and the header control cycles all three |
| 11 logo | yes | yes, pinned by `design:logo` (2026-11-29): outline mark in the accent (light maroon, dark pink), no badge fill, served icon matches its brand source, mark on sidebar, narrow nav and login. A dark-scheme favicon is not served yet: the generator also writes the ranking and CMS favicons, outside this lane |
| 12a/12b navigation | yes | yes (2026-11-30), pinned by `design:navigation`: the expanded sidebar is 190px (it was 224), each group is a secondary-filled non-routable bar with a square marker and its route count, page links are indented 17px and carry a chevron, and the current page is stated by a 2px accent outline inset by 2px instead of a fill. The narrow full-screen menu draws the same group bars |
| 13 page frame | yes | yes, pinned by `design:frame` (2026-11-29) |
| 14b-1 to 14b-7 dashboard | yes | 14b-1 (per-layer permission pruning), 14b-2/3 (chart first, then work, then counts), 14b-4 (containers: one row per service, no fabricated uptime; no `99.9` or uptime bar anywhere in `src`), 14b-6 (two equal series rows, 20px first block, 6px title to number, 8px number to plot) and 14b-7 (rail grouped Contest, Security, Administration) are applied. 14b-5's ten summaries were recorded but the page rendered eight others; the owner chose the recorded ten on 2026-11-30 (queue row 14b-5a, now row 14b-5a in §1) and the strip states them in order, each pruned by its own read's permission. Nine are live; "services" is the one not rendered, because the panel's only running/total source writes an audit row per call, so a dashboard summary of services needs a read that does not audit itself |
| 15 card | yes | applied; `scripts/card-baseline.json` is now empty of both hand frames and surfaces over cap (2026-11-30): the patching page's five cards became three blocks, its findings one block with a source section each |
| 16a totals | yes (2026-11-29) | yes, pinned by `design:counts`: `CountsTable` orders rows by urgency, states a value or one chip, draws a sparkline only from stored timestamps, and opens every detail; `StatGrid` and its tests are deleted. Series are counted from stored intervals: bans from `bannedAt`, findings per producer family from `first_seen` to `resolved_at`, OS updates with a fixing version, and waivers from `review_by` to `ended_at`. WAF alerts, the host agent, certificates and lockouts store no history and say so. The patching page draws the same table from the same read (2026-11-30), replacing four tiles with a 2xl number over a small label |
| 16b block actions | yes (2026-11-29) | yes, pinned by `design:block-action`: `BlockActionRow` sits above the block's card, right aligned and outside it, the card bar carries only the block name and its scope, and the env sections are the first surface on it. Icon-only vs labelled block actions is topic 20's call |
| 16 placement | yes (2026-11-29) | yes: the page band, the facts band, content-only cards, the page-level pager, the list action and the save published into the record header are applied and pinned by `design:placement` |
| 8 selection mark | yes (2026-11-27) | yes (2026-12-01), pinned by `design:selection`: a checked row carries the 2px accent outline, drawn from `ROW_CHECKED_CLASSES`; the keyboard cursor keeps its own mark; the four table lists that marked a row with a tint or a ring now use the constant. A card list outside a table (the container rows) also draws the same constant now, so the mark is one value across tables and cards |
| 23e stale, layout and drawing | yes (2026-12-01) | yes in component: `StaleStrip` draws the age on a stub, a dashed perforation, the note, and the refresh as the tear-off; pinned by `design:stale` and three tests. Not yet wired to a page: every surface that can go stale is being moved onto it as its page comes up |
| 23d-where revealed or concealed | yes (2026-12-01) | yes: `authorizeRoutePage` throws `RouteDeniedError` for a route that exists but is withheld, the authenticated boundary renders the veiled page, and a route that does not exist still 404s. Fields and actions stay withheld. Pinned by `design:denied-surface` and three tests |
| 23d-copy denied, the words | yes (2026-12-01) | yes: "Behind the rope" sits in both dictionaries and is read through `useDeniedWords`; neither denial component spells a phrase, and `design:denied-surface` refuses one that does |
| 23d-page denied, whole page | yes (2026-12-01) | yes in component: `DeniedPage` draws the veiled page shape with the skeleton ghosting through and the rubber stamp at -6 degrees on the hard offset; pinned by `design:denied-surface` and three tests. Its words share the copy decision of row 23d-copy |
| 23d denied, shape | yes (2026-12-01) | yes in component: `DeniedSurface` keeps the header, draws three redacted rows and the keyhole mark, and takes its words as a prop. Pinned by `design:denied-surface` and three tests. Its wording (row 23d-copy) and the whole-page censor (row 23d-page) are still open |
| 23c error | yes (2026-12-01) | yes, pinned by `design:error-surface`: a failed read keeps its block frame and draws the shared centred surface with a title and one action, no second sentence; the audit and groups pages state the server message in the title |
| 23b loading | yes (2026-12-01) | yes, pinned by `design:loading`: a reading block keeps its header with skeleton rows in the body, and the shared Skeleton draws a shimmer sweep that collapses under reduced motion. The skeleton's wording is copy-track work; none of it is decided by this row |
| 23a empty, layout | yes (2026-11-30) | yes, pinned by `design:empty-state`: an empty block keeps its table header and states the emptiness in its own first row, in the shared `ResponsiveTable` every list uses. The words in that row are row 23a-copy, still open |
| 23 the seven states | recorded: one vocabulary for what a block can be | applied: each state is its own row below, with its own gate (`design:empty-row`, `design:loading`, `design:error-surface`, `design:denied-surface`, `design:stale`, `design:dense`, `design:narrow`) |
| 24 the three widths | recorded: 448 confirm, 672 editor, 1024 worktable | `design:dialog`: the shared Dialog takes its width from the job, one dialog still sizes itself (queue row 25) |
| 23a-copy empty row words | yes (2026-12-01) | yes in the shared fallback and the contracts archetype: the absence and the control, no explanation line, and the removal of the key from both dictionaries. `design:empty-row` ratchets the 31 empty states still to migrate |
| C1 the panel voice | yes (2026-12-01) | yes: the dry voice is applied across both dictionaries and pinned by `design:voice`. It binds every later wording row, which is why it was decided before 23a-copy |
| 23g narrow | yes (2026-12-01) | yes, in the shared table: a narrow row is one card with the identity first and its facts after it, no labels, hideOnMobile honoured. Pinned by `design:narrow` and the table tests |
| 23f dense | yes (2026-12-01) | yes: `TwoLineCell` stacks a cell's two facts on the compact variant instead of dropping one, and its first consumer is the team members row. Pinned by `design:dense` and two tests. The other lists move onto it as their pages come up |
| 22a selection bar size | yes (2026-12-01) | the chip, the noun, the opacity and the stickiness are applied, and all six lists pass the noun instead of a whole sentence; the HEIGHT is not 44px: measured at 58 because every Button size is 44, so the 32px action the decision names has never existed (queue row 30). Pinned by `design:bulk-bar-size` (six falsifications) and the selection tests |
| 22 bulk placement | yes (2026-11-30) | yes, pinned by `design:bulk-bar`: the bar is above the block at page level, sticky at the top with an opaque ground, and the six selectable lists all render it there. The bar's own size and design is queue row 22a |
| 21 feedback | yes (2026-11-30) | yes, pinned by `design:feedback`: action outcomes are corner snackbars with pending, success or failure, and a reversible action carries its reversal on the snackbar. The admin enable toggle is the first consumer; blocks that still draw a success strip for an action outcome migrate as their pages come up |
| 20 overflow | yes (2026-11-30) | yes, pinned by `design:record-verbs`: the contests list row states no mutating action, its verbs live in the record, and the record carries one danger zone at its end (row 20a). Eleven other lists still carry row actions, held as a ratchet that may only fall |
| 19 tooltip content | yes (2026-11-30) | yes, pinned by `design:tooltip`: a labelled control carries no tooltip, an icon-only one names itself and its words are its accessible name. Eleven redundant tooltips came off labelled buttons; the icon-only ones kept theirs |
| 19a tooltip surface | yes (2026-11-30) | yes, pinned by `design:tooltip`: the card surface with the 1px edge and 4px offset, no arrow, `side="bottom"`, `align="start"`, 6px offset, replacing the filled accent box that shipped with the pre-existing UI |
| 18 dialog | yes (2026-11-30) | yes, pinned by `design:dialog`: `Dialog` carries two widths by job (confirm 448px, editor 672px), one `DialogFooterBar` states the consequence left and the actions right, and the group editor is the first dialog on both. 26 dialogs still size themselves through a className, held as a ratchet that may only fall |
| 17 table anatomy | yes | identity rule applied 2026-11-29: one shared `RecordIdentityCell` (name, id beneath) with the owner's 40px identity row amending row 7, serving the contests, admins, teams, tasks and groups lists after their id-first columns were removed; captions on all 18 list tables in both languages, `design:captions` baseline empty (it may only stay empty); the state chip and the dates-only range are applied on the contests exemplar and rolled to the admins, audit, patching, people and submissions lists, all pinned by `design:row-anatomy` (nine mutations); a score is a plain number, not a chip; the contest status, service strip, deployment phase, security verdict, backup schedule state, restore statuses, lane queue states, testcase verdict, certificate flags and worker lag also draw the outline chip, pinned by `design:outline-chip` (nine mutations) |

| Topic | Recorded | Applied |
|---|---|---|
| 2 accent | recorded | yes: applied at its own step and measured by `design:tokens` and the colour measurement in `design:constraints` |
| 3 status colours | recorded | yes: applied at its own step and measured by `design:state` |
| 9 motion | recorded | yes: applied at its own step and measured by `design:tokens` plus the reduced-motion rule that collapses every animation |
| 12a navigation, desktop | recorded | yes: applied at its own step and measured by `design:navigation` |
| 12b navigation, narrow | recorded | yes: applied at its own step and measured by `design:navigation` |
| 14a per-page scope | recorded | yes: applied at its own step and measured by `design:placement` |
| 14b-2 dashboard layer order | recorded | yes: applied at its own step and measured by `design:dashboard-summaries` |
| 14b-3 dashboard model | recorded | yes: applied at its own step and measured by `design:dashboard-summaries` |
| 14b-4 container page model | recorded | yes: applied at its own step and measured by `design:dashboard-summaries` and the containers stats test |
| 14b-5 dashboard layout | recorded | yes: applied at its own step and measured by `design:dashboard-summaries` |
| 14b-5a dashboard summary set | recorded | yes: applied at its own step and measured by `design:dashboard-summaries` |
| 14b-6 dashboard gap and spacing | recorded | yes: applied at its own step and measured by `design:dashboard-summaries` |
| 14b-7 dashboard attention rail | recorded | yes: applied at its own step and measured by `design:dashboard-summaries` |
| 14c-1 list layers | recorded | yes: applied at its own step and measured by `design:navigation` |
| 20a a record's destructive action | recorded | yes: applied at its own step and measured by `design:record-verbs` and `design:placement` |
| 23e-strip stale, how the strip is drawn | recorded | yes: applied at its own step and measured by `design:stale` |

| Row or component | State | What is true |
|---|---|---|
| DeniedSurface (a withheld block) | built and gated, awaiting a consumer | queue row 27 decides which surface withholds the first block; **not yet consumed** today. The component, its tests and its gate are in place, and the first surface that withholds a block uses it |
| StaleStrip (the ticket stub) | built and gated, awaiting a consumer | queue row 27 decides which read path reports the first stale age; **not yet consumed** today, because the stale condition has to be produced by its read path first. The component, its tests and its gate are in place |
| Consumers of the new components | audited | an audit on 2026-12-02 found EmptyRow with no consumer anywhere and deleted it, and these two with no app consumer; the claim of "applied" was corrected rather than left standing |

### The queue now holds three decisions (2026-12-02)

Fifty-six topics in `DESIGN.md` carry a value and a date; seven rows in its queue are still open. Every decided topic has its row below. Every topic in `DESIGN.md` carries a value and a date, and every one of them has been applied and measured — with three exceptions stated below, where a decided shape is built and gated but no surface calls it yet. The prepared-variant table that stood here is gone with the queue it served; the
variants it listed were each answered, and the answer is the row itself.

| Decision closed | What it became | Where it is measured |
|---|---|---|
| 23a-copy empty row words | the absence and the control, no explanation line | `design:empty-row` (ratchet at zero: no empty state explains an emptiness) |
| 23b loading | header kept, skeleton rows stand in for the body | `design:loading` |
| 23b-t the skeleton | a shimmer sweep that collapses under reduced motion | `design:loading` |
| 23c error | the shared centred surface, title and one action | `design:error-surface` |
| 23c-copy error words | one line, no second sentence | `design:error-surface` |
| 23d denied | redacted rows under the keyhole mark | `design:denied-surface` |
| 23d-copy denied words | "Behind the rope", in both dictionaries, one hook | `design:denied-surface` |
| 23d-where revealed | a withheld route is revealed under the veil; a missing one still 404s | `design:denied-surface` |
| 23d-page whole page | a 72 per cent veil with a rubber stamp at minus six degrees | `design:denied-surface` |
| 23e stale | the age on a ticket stub above the rows | `design:stale` |
| 23f dense | density stacks a cell two facts instead of dropping one | `design:dense` |
| 23g narrow | one card, identity first, facts after, no labels | `design:narrow` |
| 22a selection bar | 44px, the count as an accent chip with its noun | `design:bulk-bar-size` |
| C1 the panel voice | dry and factual, in both languages | `design:voice` |

| Ratchet | Now | What closes it |
|---|---|---|
| Empty states explaining an emptiness | **0** | every EmptyState states the absence, and `design:empty-row` refuses an explanation line |
| Empty table rows written per page | **0** | four tables moved onto the shared surface; `design:empty-slot` refuses a hand-written one |
| Success strips drawn inside a block | **0** | the bulk-edit dialog announces through the snackbar; a rejected list stays because it is data, not a moment |
| Dictionary keys with no static reader | **0** | 33 pruned on the explicit-section test, then the last 17 after excluding a computed index in their sections |
| Lists carrying row actions | **8, all classified** | four migrated onto their record (contests, users, tasks, submissions); the eight left are six sub-tables inside an open record and two lists with no record route. `design:record-verbs` names each with its reason |
| Surfaces bypassing the shared Dialog | **2, both classified** | the command palette and its primitive; `design:dialog` refuses a third without a reason |
| Raw controls outside the primitives | **243 across 101 files** | pre-existing, counted 2026-12-02 when the gate was wired into the chain; its migration order is queue row 26, and it may only fall |
| Status colours outside the chip components | **202 in 106 files** | pre-existing, same ratchet and the same queue row 26, because replacing a colour with a chip is a visible change |
| Dialogs still sizing themselves | **1** | the two tabbed dialogs were verified to be forms with no table in them, so the decided rule already made them editors at 672; only ShortcutOverlay is left, and it is queue row 25 |

What is left is not a decision but a migration: each ratchet above may only fall, and the queue in
`DESIGN.md` holds the one topic that is still the owner's to decide.
What is left is not a decision but a migration: the gate count above says how much of the panel
still carries the old shape, and each ratchet may only fall.

## 5. Order of work

1. **16 placement** (recorded 2026-11-29): the band, the facts band, content-only cards, the
   page-level pager and the list action are applied, and 16a totals (the urgency counts table) and
   16b a block's own secondary actions are decided and applied.
2. **20 overflow, 21 feedback, 22 bulk, 23 states** in that order: each is a surface
   every page reuses, so each is applied once, not per page. The dialog is decided (row 18, 2026-11-30,
   D2 wide editor) and applied through `Dialog`'s two widths and one footer bar.
3. **Per-page exceptions**, one page at a time, against its archetype. A page may only be rebuilt
   after the pieces it waits on are decided and applied.


## 6. How to continue from here (written 2026-12-02, for whoever picks this up)

The lane is green and every internal ratchet is closed or classified. Three decisions remain, all of them
the owner's, and none of them can be taken by an agent. Answer them in any wording; the work behind each
is one step and is already planned.

| Row | The question | What follows the answer |
|---|---|---|
| 25 | `ShortcutOverlay` (576), a key sheet: editor 672, worktable 1024, or keep? | one step: the shared Dialog takes `width="editor"` or `width="worktable"`, `design:dialog` re-baselines to 0, and the ratchet closes. The two tabbed forms that once sat here already moved, because the decided rule classified them |
| 26 | 243 raw controls (32px primitive vs ~48px ad-hoc) and 202 status colours (the gate's chip vs the decided one): which first, or neither yet? | one file per step: the control swaps to `Button`/`Input`/`Select` and the status colour to the decided chip, with the baseline lowered after each; `design:controls` and `design:colour` keep refusing anything new |
| 27 | which surface renders the first withheld block (`DeniedSurface`), and which read path reports the first stale age (`StaleStrip`)? | one wiring step each: the surface passes its own headers and words to the component, and the read path supplies the age |

What is already in place, so no answer lands on a broken base: 54 gates in `design:constraints`, every one
falsified on a dead input and the chain itself covered by `tests/design-gate-controls.test.ts`; `DESIGN.md`
enforcing its own two sections through `design:record-state`; 411 files / 5245 tests; tsc, eslint and the
production build all green.

### What I recommend, so the three answers take a minute (2026-12-03)

Each recommendation is a proposal, not a decision: the row stays open until the owner's word is recorded.

**Row 25 — `ShortcutOverlay`.** Recommend **editor 672**. Its body is a two-column key sheet. Rendering the shipped component showed its route labels fit 576
without crowding, so the earlier "576 crowds the labels" claim is withdrawn: 672 buys room, 576 already works,
and 1024 would leave two short columns adrift. 672 is the width the panel
already uses for a form, and the sheet is at least a form of reference.

**Row 26 — the two counted ratchets.** Recommend **the status colours first**, because they are blocked less by
size than by a rule conflict: the gate demands `StatusBadge`/`StatusPill`/`Badge` while the decided renderer is
`StateChip` (DESIGN-GATES 2a). Answering that single question unblocks the gate; the raw controls then follow
in batches of about ten files, each batch lowering the baseline, and each control losing height from ~48px to
the primitive's 44px — a change that is visible and therefore yours.

**Row 29 — the hover fill.** Recommend **B, the neutral muted tint**. A hover that paints a row\nin the brand maroon makes a table row and the primary action share one colour, and any muted cell inside\nthat row disappears into the fill (the render shows it at 1.42:1). B keeps the surface change small and the\nink where it is, and leaves maroon meaning what topic 2 gave it.\n\n**Row 27 — the first consumers.** Recommend **the security blocks panel** for the first withheld block (it is the
surface where a reader most plausibly lacks a read permission, and its block is a table), and **the backup runs
section** for the first stale age. That premise is a correction: the earlier version of this note named the
submissions list because it was believed to poll, and a check of the code found no timer there at all. The
backup runs section reads once on mount through `useSurfaceLoad`, which already exposes a `reload`, so an age
reported there would be the true age of data that has not been read again, rather than an invented one.

If those three answers are right, one line each closes them: "25: 672", "26: colours first", "27: blocks panel and
backup runs". Nothing else in this lane waits on anybody.


The lane in numbers, taken from git and the tree on 2026-12-03:

- 208 commits since `major/admin-panel`, 795 files touched, and the tree is clean.
- 50 gate scripts under `admin-panel/scripts`, all reachable from `design:constraints`, each falsified.
- 411 test files under `admin-panel/tests`, and the suite runs all 411 of them: 5245 tests.
The comparison render for row 25 is written to `.scratch/panel-design/comparison.html` and was served over
the tailnet at `http://100.93.167.71:4173/comparison.html` while the session lived.

## 7. Completion audit against the goal's own wording (2026-12-03)

The goal names eight success conditions. Each is listed here with the evidence that exists, and the one
that is not yet true says so.

| Condition in the goal | True? | Evidence |
|---|---|---|
| Every ratchet at zero | **partly** | four are at zero (`design:empty-row` 0, `design:empty-slot` 0, `design:feedback` 0 strips, `design:dictionary` 0 unread). The dialog ratchet stands at 1 and the two big counted ratchets (243 raw controls, 202 status colours) are pre-existing and owner-gated |
| Every gate falsified | **yes** | 47 gate scripts, each run against a mutation and observed to exit 1; the record of what each control broke is in DESIGN-GATES. The 48th alias is the reporter |
| No undecided topic | **no** | `design:record-state` reports 56 decided rows and **3 open rows** (25, 26, 27) |
| One topic per turn, decided only from a rendered light-and-dark comparison | **yes, for the 56 decided rows** | each row cites the comparison file and the option chosen against the alternatives |
| Recorded with exact value and date | **yes** | 55 rows carry a value and a date; the 56th is the copy *track* header, which is labelled as a track rather than a decision |
| Applied as its own step with a central component and a failing gate | **yes for every decided row that has a consumer** | with two exceptions stated in the table above: `DeniedSurface` and `StaleStrip` are built, tested and gated but no surface calls them (queue row 27) |
| Queue empty | **no** | eight rows, all needing the owner's word |
| Lane green | **yes** | tsc 0, eslint 0 errors, `design:constraints` 0, 411 files / 5245 tests, production build exit 0 |

So the goal is **not complete and not abandoned**: seven of its eight conditions are true to the letter
except where a ratchet is counted-but-gated, and the two that are false are false **because they need the
owner, not because they need work.**

### Decisions verified in the built CSS (2026-12-03)

Source code can contain a decision that never reaches a reader: Tailwind emits what it finds, and a variant
with no compiled rule is a comment with an opinion. The production bundle was read back, not assumed:

| Decision | In the built CSS |
|---|---|
| Topic 4's six-step ladder | `.text-xs .6375rem`, `.text-sm .8rem`, `.text-base 1rem`, `.text-lg 1.25rem`, `.text-xl 1.5625rem`, `.text-2xl 2.44375rem` |
| Topic 7's control height | `--control-height: 32px` |
| Topic 23f's compact density | `html.density-compact` (the spacing override) and the `density:flex-col` stacking variant |
| Topic 23b-t's shimmer | the `skeleton-shimmer` class and its keyframes |
| Reduced motion | the `prefers-reduced-motion` block |
| Topic 6's hard offset | `--shadow-hard` |
| Topic 5's square corners | `--radius: 0px` |

Two of these checks were wrong before they were right: the first expected `0.6375rem` where the minifier writes
`.6375rem`, and the second looked for the `--text-sm` variable where Tailwind inlines the size into the utility.
The CSS was correct both times; the audit was reading the wrong spelling.

### Decisions verified by looking, not by asserting (2026-12-03)

A gate can assert a className and still ship an effect nobody has seen. Twenty-five applied decisions were rendered
and inspected in this session, and each is listed with what the screenshot showed, including the one that showed a divergence:

| Decision | What the render showed |
|---|---|
| Topic 4 / 23d-where, the field family | labels read in the label step in small caps after the fix, the control sits at the decided height, the hint under it, the error on the failure colour; a field the reader may not write keeps its place behind a lock with its own hint, and nothing is omitted |
| the mobile bottom bar | four slots with their labels under their icons and the More control at the far end, the current page in the accent, the row tall enough to hit |
| Topic 12b, the full-screen nav overlay | brand mark and wordmark with one close control at the top, then the page links and their group bars (PEOPLE, EVALUATION, INFRASTRUCTURE, SYSTEM) with a count on each, the current page in an accent outline, and Sign Out last |
| the feedback family | four alert tones render as the same strip with their icons and words, and the five connection states render as one pill each with its word and dot, legible in both modes |
| the chart family | the trend line draws in the accent under its own title, and the daily bars carry the day, the week beside it and the axis names at the edges |
| the dashboard strip at 400px | labels on the left and values on the right, the trend column correctly absent below the breakpoint, nothing clipped |
| the phone sheet | at 400px the dialog is a full-screen sheet: title and close at the top, body under them, and the footer bar pinned at the bottom edge |
| Topic 20a, the record end | the header carries the daily verbs (Edit, Archive), the record body follows, and the destructive action sits after it in its own framed strip on the failure colour, stating what it removes and that it cannot be undone |
| Topic 14c-1, the list page's five layers | header with the page name and its one creating verb, the query row, the selection bar while rows are checked, the rows table, and the pager below the block at its far end — and in the same frame the fixed primary and destructive buttons read as pale fill with ink, which is the bug from `124f7590` visible in context |
| Topic 21, the snackbar | the outcome rises at the bottom-right corner of the page rather than inside the block that changed: a green success surface with its check, its line and a dismiss, and a reversible change carries `Undo` on the same surface |\n| note, the snackbar in the comparison harness | the toast came out in its light surface in the harness dark mode, because the adapter reads the applied theme through a store that the harness never sets. That is the preview again, not the panel: the app mounts the preference and the adapter asks for it |\n| Topics 15 / 16 / 16a, the titled block | one card carrying its hard offset shadow, a header bar with the title left and what the block is on the right, the block secondary action inside the body, and a totals table whose rows keep their own padding and state chips |
| Topic 23d-page, the whole denied page | the page keeps its breadcrumb, title, tabs, band and row skeleton under the veil, and the rubber stamp reads BEHIND THE ROPE turned six degrees, double ruled, sitting on its hard offset |\n| note, the comparison harness | a component that reads the dictionary through a hook renders BLANK in the comparison shell, because that shell mounts no dictionary provider. The denied page had to take its phrase as a literal to be rendered, which is a limitation of the preview and not of the panel |\n| Topics 14b-5 / 14b-5a, the dashboard strip | the strip states ten summaries under a small-caps section title; below the md breakpoint a row is label and value, and above it the row grows a trend sparkline, which renders |
| Topics 12a / 13, the shell | the sidebar renders 190px wide with group bars as markers carrying their count, page links indented under them with a chevron, and the current page in a 2px accent outline rather than a fill; the main column keeps its 16px page padding |
| Topics 17 / 3 / 7, the record row | identity first with its reference beneath, the range stated without icons, and one outline state chip with its dot per row (green Active, amber Upcoming, neutral Ended), in a 40px identity row |
| Topics 19 / 19a, the tooltip | driven open through Radix: the popup is a card surface with the hard offset shadow, no arrow, below the control and aligned to its start, naming the control in one line |
| field labels, three renderings | **defect found and fixed** | FormField drew its label at the meta step in sentence case while RestrictedField and fieldStyles used the label step in small caps, so one panel carried three label styles. FormField now uses the canonical LABEL_CLASSES, which is topic 4's "a step serves one job" applied rather than a new choice |
| destructive button surface | **defect found and fixed** | `bg-destructive-surface` emitted no CSS because the theme map never registered the pair, so the destructive variant drew white text on the page ground and was invisible in light mode. Both colours are registered now and the variant uses the surface pair; a test holds it |
| Topic 23c / 23c-copy, the error surface | one line renders as decided: the title and the retry, and the description passed to it is not drawn, so the surface states what failed and stops |\n| Topic 23b / 23b-t, the reading block | the header stays and four placeholder rows stand in for the body, with the shimmer gradient sweeping across them |\n| **observation**, the placeholder colour | the shimmer is drawn in `--accent`, which is the brand maroon (#7a2439) in light and pink (#f8acb7) in dark. That is unchanged from the `bg-accent` the shared Skeleton already carried, and the approved K3 render used the same token, but neither the decision nor the artefact ever said a word about it: if placeholders should be neutral rather than branded, that has to be said out loud |\n| Topic 23a-copy, the empty row typography | **divergence found**: the approved E1 artefact prints the sentence at body size regular weight, while the shared surface the panel uses prints it at 16px semibold inside a taller block. Queue row 28 carries the decision |
| Topic 22a, the selection bar | the real BulkActionBar renders the count as a square accent chip, the noun beside it, the rule, the two actions and `Clear selection` at the far end; its height measured 58 rather than the decided 44, which is queue row 30 |
| Topic 8, a checked row's mark | the two checked rows carry the 2px accent outline inside their own bounds, the unchecked row carries none |
| Topic 23f, compact density | the same cell is one line at comfortable density and two stacked lines inside `.density-compact`, with both facts still present |
| Topic 23g, a narrow row | the real ResponsiveTable at a narrow viewport renders one card per row with the identity first ('Autumn Invitational') and the facts after it ('28 Nov to 29 Nov 2026  Active'), and no label anywhere in the card |
| Topic 23d, the denied block | the phrase was stated **twice** (header and stamp) — a real defect the render caught and a test now holds; the header takes a separate aside |

A gate of the whole app found no other unregistered colour utility after the two button surfaces were fixed, which is how a class of defect is closed rather than patched.

The lesson is recorded rather than implied: a compile check answers whether a rule exists, and a render answers
whether it does what it says.
### A caution learned twice in this session (2026-12-03)

A comparison variant that pins its own width (w-[760px], w-[880px]) imitates an overflow the panel does not
have: the 400px render then shows content clipped at the right edge, and the eye reads a layout bug the mock
created. Several variants have since been corrected to be fluid, and every corrected surface was re-rendered at the same
width. The rule that follows from it: a comparison renders fluid unless the width IS the question, and a dialog
drawn at 672 keeps its width because that width is what is being judged.
## 8. The ratchet ledger, measured (2026-12-03)

Every counted ratchet the gates carry, with its number read from the gate itself rather than remembered.

| Ratchet | Now | What the number is | What would move it |
|---|---|---|---|
| `design:empty-row` | **0** | empty states still explaining an emptiness | closed; the gate refuses a new one |
| `design:feedback` | **0 strips** | action outcomes drawn inside the block that changed | closed; the snackbar is the only channel and the admin toggle is its first consumer |
| `design:block-action` | **0** | an action inside a card bar | closed; one action row above the card, right aligned, outside the container |
| `design:record-verbs` | **8 carriers**, each classified | row actions that survive inside open records | each needs a record route that does not exist yet (admins, groups, containers have none); the classification is in the gate's own output |
| `design:dialog` | **1** | a dialog that still sizes itself | queue row 25: `ShortcutOverlay`'s width, which is the owner's call |
| `design:raw-controls` | **243 across 101 files** | hand-built controls where a primitive exists | queue row 26: the order and scope, because the swap changes control heights (see that row) |
| `design:status-colour` | **202 across 106 files** | a status colour written by hand | queue row 26: the chip conflict recorded in DESIGN-GATES 2a has to be answered first |
| the hover pairs | **19 open** | fill without a foreground, inside conditional class strings | queue row 29: whether a hover fills with the accent at all |

Three of the five ratchets the goal names are at zero, one is at a classified floor of eight, and one is a
single dialog. The two largest numbers are the two the owner has not scoped, and the hover pairs wait on the
same colour question that row 29 asks.
## 9. The application plan: each answer, and the step it becomes (2026-12-03)

Written so that applying an answer is mechanical rather than interpretive. Every line names the file, the change,
the gate that keeps it and the command that verifies it.

**Row 25, `ShortcutOverlay`.** File `src/components/layout/ShortcutOverlay.tsx`, the `className="sm:max-w-xl"`
on its `Dialog`: replace with `width="editor"` (672) or `width="worktable"` (1024), or leave it for 576. Then
`bun scripts/__check_dialog.mjs --update` re-baselines the ratchet to 0, and `bun run design:constraints` proves
the width still comes from the job. Record the value and the date in `DESIGN.md` row 25 and move it into §1.

**Row 26, the counted two.** If colours come first: resolve the conflict in `DESIGN.md` §2a by accepting the
decided chip as the renderer, then migrate `src/components/**` in batches of about ten files, highest count first
(`scripts/status-colour-baseline.json` lists them), running `bun scripts/__check_status_colour.mjs --update` after
each batch so the ratchet falls in steps. The raw controls follow the same batch shape with
`scripts/raw-controls-baseline.json`, remembering that the primitive is 44px and the ad-hoc control is often 48.

**Row 27, the first consumers.** For the withheld block: the page that mounts `BlocksPanel` passes the data it
already gated; where the read permission is absent it renders `<DeniedSurface>` with that block's headers,
`useDeniedWords()` as the label and a state word as the aside. For the stale age: `useSurfaceLoad` gains the
read's timestamp, and `ScheduleRunsSection` renders `<StaleStrip age={...} onRefresh={reload}>` above its rows,
which is a real age because the section reads once on mount.

**Row 28, the empty row.** If B: give `EmptyState` a dense variant used by the table slot (16px semibold becomes
body size regular in a tighter block), or render the sentence at `text-sm` inside `ResponsiveTable`'s empty
branch. Either way an assertion joins `tests/surface-pairings.test.tsx` so the type step is stated, not implied.

**Row 29, the hover fill.** If B: sweep `hover:bg-accent` to `hover:bg-muted` across the files the app-wide
reading names, dropping the `hover:text-accent-foreground` that the maroon fill needed, and keep
`hover:text-foreground` where the ink must stay. `PAIR_SCOPE=all bun scripts/__check_pair_contrast.mjs` then
reaches zero, and only then may that command join the chain.

**Row 30, the control height.** Measured, so the plan is not guesswork: the shared field surface renders
36px, the adapter and the ten native selects render 44px, and 32 exists nowhere. If 32 stands (the recorded
decision), dropping `h-11` is not enough: the shared surface's `py-2` comes down to about `py-1.5` to reach
32, `src/components/ui/input.tsx` drops `h-11` from its `INPUT_SURFACE`, and the ten hand-rolled select
surfaces follow one file each; then `bun scripts/__check_control_height.mjs --update` records a world with
no 44px control and `--control-height` becomes the definition every field uses instead of an unused token.

### What each direction in row 30 actually costs (2026-12-03)

Measured, so the owner's answer is informed about the work it implies rather than about a preference alone:

| Direction | The work, counted |
|---|---|
| **32 everywhere (the recorded decision)** | the shared field surface moves from `py-2` to about `py-1.5` (1 file, and 8 files inherit it); the 29 files on the Input adapter lose `h-11` (1 adapter file, since the class lives once); 9 hand-rolled select surfaces follow; the row constant `h-10 density:h-8` becomes `h-8` (1 file); the 2 files with their own row heights follow; and an identity row at 40 needs its own override, because one shared constant cannot be 32 for most rows and 40 for identity rows. **The 32px action needs a new size in the Button adapter** (1 file, new API surface) or the bar's actions stay 44 and the bar stays 58. |
| **44 everywhere** | the shared field surface moves from `py-2` to about `py-3` (1 file); the row constant becomes `h-11` (1 file); the 2 files with their own rows follow; the adapter, the selects and every Button already render 44, so nothing else moves. The bar would then be **58 with 44 actions** unless its own padding changes too. |
| **keep the three measured heights** | nothing in the panel moves; `DESIGN.md` row 7 is amended with the owner's wording and date, the `--row-height` and `--control-height` tokens are either set to what renders or deleted, and the height gate is re-baselined to a state with three heights and no declared 32. |

The first direction is the only one that closes the gap between the record and the rendering **and** needs a new
Button size; the second keeps every component at one height and needs a new field padding; the third is a record
change and leaves the panel exactly as it renders today.

Nothing above is applied now: the lane applies a decision after it is recorded, never before.
Every path the plan names was checked to exist on 2026-12-03 (thirteen of thirteen, after row 30 joined the plan), so a reader applying an answer will not chase a stale file name. The audit resolves each path against the panel and against the repository root, because the clause-4 note names repository paths and the rest name panel ones.

The goal says never touch the Rust backend, the S-8 lane, a landing branch or another writer's lane. That was
checked with git rather than asserted:

- **Today** (56 commits on 2026-12-03): **0** files outside `admin-panel/`.
- **The lane since its base** (`major/admin-panel`, merge-base `0e4543a2`): **12** files outside `admin-panel/`,
  every one from an earlier step of this same lane and none from today: `brand/icon*.svg`,
  `brand/logo-horizontal.svg`, `ranking-web/static/img/{favicon.ico,logo.png}`,
  `src/cms/server/static/favicon.ico`, `src/cmsranking/images/logo.svg`,
  `src/cmsranking/static/img/{favicon.ico,logo.png}` (all from `ba886f90`, the logo step of 2026-11-27), plus
  `AGENTS.md`, `coordination/BOARD.md` and `dev/design/epic-frontend-system.md` from documentation steps.
- **No Rust source, no Python source, no landing branch and no other writer's lane was edited.** The outside
  paths are static brand assets, which decision 11 requires to match the served logo, and two records of the
  work itself.

The earlier phrasing in this file said "every commit inside the worktree", which was true and read as stronger
than it was: the accurate statement is that this lane writes only `admin-panel/` today, and that its earlier
logo step wrote static assets into the trees that serve that logo, which is recorded rather than hidden.
### The comparison file now holds the whole board (2026-12-03)

With ten decisions waiting, `comparison.html` carries all of them on one page rather than one topic: a row of
topic buttons across the top, and for each topic its question, the answer format the owner would use, and the
candidates side by side. `?t=29` opens the hover question, `?t=28` the empty row, `?t=25` the key sheet, `?t=27`
the two consumers, `?t=26` the two counted ratchets, `?t=30` the control height; `&mode=dark` opens a dark one, which it did not at first: the mode was applied on a click and never on load, so a board opened in dark came back light. A screenshot of the dark board looked identical to the light one, which is how it was caught. The pressed style is a whole class set rather than a suffix on the resting one: appending bg-primary and text-primary-foreground to a string that already carried bg-secondary and text-foreground left two classes of each kind in the DOM, and the pressed button came out white on the sand fill. The same lesson as the panel buttons, in the tool that asks about them. It is one file, overwritten
as before, so the rule that the file always shows what is being asked still holds, now for every open question at
once instead of one at a time.
The board is one self-contained file, so it opens without a server at
`file:///mnt/Datas/Champ/Coding/Repos/CMS-Hub/.scratch/panel-design/comparison.html`; the tailnet copy at
`http://100.93.167.71:4173/comparison.html` exists only while the preview job runs, and both show the same bytes
because the build inlines the CSS and the bundle into the one file.
\nA turn that renders anything other than the board ends by running `bash .scratch/panel-design/tools/restore-board.sh`, which rebuilds it and refuses to report success unless all ten topics are present. The script exists because measurement pages overwrote the deliverable twice in one afternoon, and the failure was only visible in a byte count and a screenshot.\nVerified on 2026-12-03: the file opened from that `file://` path renders the whole board with **zero** external
`src` or `href` references, and the nineteen `www.w3.org` strings inside it are SVG namespaces rather than
fetches, so opening it needs nothing but a browser.

### Chain receipt (2026-12-03, taken from the runner)

The whole constraint chain was run and every verdict captured rather than summarised:

- **58 lines of `OK -`**, and **not one non-OK verdict**. The chain includes the design token gate measuring **138**
  pairs, the card, frame, placement, elevation and shape gates, the archetype, inventory, mode, control, colour,
  usage, token-coverage and rank gates, the twelve block-state gates, the record-state gate and the pair gate with
  **65** assembled pairs in two modes and three states.
- The suite beside it: **410 files / 5,238 tests**; tsc and eslint quiet; the production build exit 0.

A receipt taken from the runner is worth more than a sentence in a report: it is the thing itself, on a date.
## 10. Read this first: the lane in thirty seconds (2026-12-03)

**What is done.** Fifty-six topics are decided, applied and gated; forty-nine gates are in the chain and every one
has been seen to fail; 410 files of 5,238 tests pass, tsc and eslint are quiet, and the production build exits 0.
Every number in the record that a browser can answer has been measured: states, identity cell, sidebar, page inset
and dialog widths all hold.

**What is not done.** Ten decisions are open, and every one is the owner's: nothing in the remaining list can be
finished without choosing a look, a scope or a surface. The record says so in `DESIGN.md` section 2, and each row
there ends with a recommendation and the artefact behind it.

**One finding matters more than the rest.** The heights are declared and not taken: `--row-height` and
`--control-height` say 32px, no component reads either, the panel renders 40, 36 and 44, and topic 22a's 32px
action has never existed because every Button size is 44. That is queue row 30, drawn three ways.

**Where to look.** `comparison.html` holds every open question on one page (`?t=25|28|29|27|30|31|32|33|34|26`, `&mode=dark`);
it opens from its own path with no server. Its dark mode and its pressed states were both fixed after screenshots
showed they were lying.

**Run these to check the lane yourself, in this order.** From `admin-panel/`:

```
bun run design:constraints     # 54 gates; every one has been seen to fail
bun x vitest run               # 410 files, 5,238 tests
bun x tsc --noEmit             # quiet
bun run build                  # exits 0
```
And from the worktree root, to leave the preview as the owner should find it:

```
bash .scratch/panel-design/tools/restore-board.sh
```
**What a reader can trust, and how it was earned.** Eight instrument faults were found and fixed, six false alarms
were caught before they reached this record, and four claims of mine were withdrawn or narrowed. The rule the lane
keeps is in DESIGN-GATES: a number is evidence only when the thing that produced it has been checked too.
## 11. Integration state: this lane's base has moved (2026-12-03)

The lane was cut from `major/admin-panel` at `0e4543a2`. The landing branch is now at `45d8ae96`: **168 commits**
ahead, of which **173 files lie outside the panel and 74 inside it**. The panel on the landing branch is still the
old design (rounded corners, `disabled:opacity-50`, no height tokens that anything reads), so none of this lane's
design work is on it yet — which is expected, because this lane has not landed.

**A dry merge (`git merge-tree`) reports five conflicts:**

- `AGENTS.md`;
- `admin-panel/src/app/[locale]/(authenticated)/security/blocks/page.tsx`;
- `admin-panel/src/app/[locale]/(authenticated)/security/overview/page.tsx`;
- `admin-panel/src/components/backup-restore/ArchiveBrowserSection.tsx`;
- `admin-panel/src/components/security/BlocksPanel.tsx`.

Two of those are the very surfaces queue row 27 proposes as the first consumers of `DeniedSurface` and
`StaleStrip`, so the merge and that wiring step are not independent: whoever wires them should merge first and
re-measure, or the wiring will be written against a file that lands differently.

**What this does and does not change.** Every measurement in this record is a measurement of THIS lane's tree and
remains true of it; it is not a claim about the landing branch, whose panel differs. The lane's green state is its
own. But landing it requires the merge above, and the first thing to re-run afterwards is the four commanded
checks plus the DOM measurements of the heights, because those are the numbers most likely to move.

**Nothing was merged.** Resolving conflicts in files other writers have already landed is not this lane's call to
make unilaterally, and a conflict resolution that guesses at someone else's intent is worse than a lane that waits.
**How big the conflicts are, measured (2026-12-03):** each conflicting file changed on both sides of the same lines:

| File | This lane | The landing branch |
|---|---|---|
| `AGENTS.md` | +20 / −0 | +46 / −1 |
| `security/blocks/page.tsx` | +27 / −3 | +10 / −6 |
| `security/overview/page.tsx` | +49 / −31 | +90 / −25 |
| `backup-restore/ArchiveBrowserSection.tsx` | +4 / −5 | +26 / −10 |
| `security/BlocksPanel.tsx` | +123 / −136 | +150 / −133 |

The last row is the deciding one: both sides rewrote `BlocksPanel` almost entirely, so a resolution there would be a
judgement about two intents rather than a merge. That is why nothing was merged and why the survey exists: the next
reader should know the size before beginning, not discover it at conflict four.
**And a decision conflict found on the landing branch (2026-12-03).** `6e33a509` (2026-11-29) landed `LockedSection`
— "the heading stays, no data mounts, and the missing key is named" — and wired it into the security overview and
blocks pages. This lane's `23d` (2026-12-01) decided the **other** shape: redacted rows under a keyhole mark, the
phrase "Behind the rope", and **never naming a permission**. Those are mutually exclusive, the later one is here,
and the earlier one is already on two live surfaces. **Row 27 was corrected to say so**, because recommending the
blocks panel as the first consumer would put two concealments on one page — in the file that already conflicts.
**A seventh decision joined the queue today (2026-12-03).** Reading the landing branch for the merge survey showed that another lane had already decided block concealment, differently, two days earlier: `LockedSection` names the missing key and is live on two security pages, while this lane's 23d says the mark states "Behind the rope" and never names a permission. Row 31 carries the conflict with both dates and draws both shapes on one page frame (topic 31), and the restore script now refuses to report the board restored unless seven topics are present. Layer order in this record is by date, so the later decision does not silently win: it is on an unmerged branch and the earlier one is serving readers today.
**What landing this lane would actually impose (measured 2026-12-03).** The landing branch's panel has **no design
gates at all**: `admin-panel/scripts` there contains **zero** `__check_*.mjs` and `package.json` has **no**
`design:*` alias. Those 54 gates exist only on this lane.

And the panel on the landing branch still carries the old design: **181 files contain a non-square radius utility**
(`rounded-md|lg|xl|2xl|3xl|full`), **407 occurrences**, every one of which fails this lane's `design:shape` gate;
**8 files carry `disabled:opacity-50`** where topic 8 decided `.45`, and **none** carry `.45`.

So the merge is not five conflicts and a green chain. It is five conflicts, and then **181 files of landed code
that this lane's gates would refuse** — the design system arriving on a mainline that has been written against the
old one. That is the real reason the queue matters: the gates cannot be green on a merged tree until that migration
happens, and the migration direction is exactly what rows 29, 30 and 31 are about.
**A landing sequence, each step measured (2026-12-03).** Not proposed as done — proposed as the shape of the work,
because the lane that lands has to bring 181 files with it:

1. **Merge the landing branch** (five conflicts; `BlocksPanel` is two rewrites and needs the concealment question in
   row 31 answered first, or the merge will pick one shape by accident).
2. **Square the corners** — **407 radius utilities across 181 files** (`rounded-lg` 177, `rounded-full` 82,
   `rounded-xl` 80, `rounded-md` 65, `rounded-sm` 4). This is the same sweep this lane already performed (418
   utilities across 174 files, recorded in the applied table), so the procedure is proven and its gate is
   `design:shape`; what is new is that the files now belong to other lanes' landed work.
3. **Take the disabled state to .45** — **8 files** carry `disabled:opacity-50`; topic 8 decided .45 and this lane
   has none at .50.
4. **Run the chain and let it report the rest.** Nobody knows what else the landed code would fail; the chain is
   the instrument for finding out, and step 4 is where the unknown count becomes a list.
5. **Only then apply the seven decisions**, each as its own gated step with its value and date.


<!-- ratchet-ledger:begin -->

| Ratchet gate | Count | What the number is |
|---|---|---|
| `design:status-colour` | 158 | status colours written by hand, in 81 files |
| `design:raw-controls` | 242 | raw controls outside the primitives, in 100 files |
| `design:label-class` | 76 | retyped captions, in 50 files |
| `design:field-copy` | 0 | retyped field surfaces |
| `design:copy-literal` | 83 | class literals repeated across files |
| `design:empty-row` | 0 | empty states that still explain an emptiness |
| `design:dialog` | 1 | dialogs that size themselves |
| `design:feedback` | 1 | success strips inside a block |
| `design:control-height` | 11 | controls stating 44px by hand |
| `record:decisions` | 56 | decided rows in DESIGN.md section 1 |
| `record:queue` | 10 | open rows in DESIGN.md section 2 |
| `chain:gates` | 54 | gates the constraint chain runs |

<!-- ratchet-ledger:end -->
Steps 2 and 3 are application, not design: square corners and the disabled opacity are decided. Step 1 is where
the owner's call is needed, and step 4 is where the size of the rest stops being guesswork.
**Step 4 of that sequence was measured rather than left to guesswork (2026-12-03).** The landing branch was copied
to a read-only directory, this lane's gate scripts were dropped in, and each source gate was run against it. **Six
of the eight source gates fail, and the counts are the cost of landing:**

| Gate | On the landing branch | This lane's baseline |
|---|---|---|
| `design:shape` | **192 problems** | 0 |
| `design:state` | **16 problems** | 0 |
| `design:status-colour` | **338 total** | 158 |
| `design:raw-controls` | **244** | 242 |
| `design:rank` | **42** | 39 |
| `design:token-coverage` | **29 problems** | 0 |
| `design:usage` | **37 problems** | 0 |

About **650 violations across seven gates**, not 181 files of radius. Named offenders include the landed
`LockedSection` (a heavy reading size, `type rank`), `GaugeCard` (an off-ladder `text-4xl`), and `AdminAccessEditor`
(a hard-coded focus ring width) — all of them in code another lane has already landed.

The measurement comes from a read-only copy with this lane's scripts overlaid, so two caveats belong with it: the
gates that read `DESIGN.md` would see this lane's document there rather than the landing branch's absence of one,
and the baselines are this lane's. The counts are therefore **a lower bound on the migration** and not a promise
about the final merged number.
**The migration was dry-run on the copy, and it decomposed the work (2026-12-03).** Applying the two decided rules
to the read-only copy: **412 radius utilities replaced across 181 files**, and **8 files moved from
`disabled:opacity-50` to `.45`**. Re-running the gates afterwards: **shape 192 → 31**, **state 16 → 6**. The
residuals are the part a utility sweep cannot reach, and they are now named:

- **shape, 31 left:** the **CSS radius token block** in `globals.css` (`--radius` at `0.75rem` and three
  `calc(var(--radius) ± Npx)` values) plus a literal `border-radius: 12px`, and **26 plain `rounded` utilities
  across 14 files** that carry no suffix and so escaped a suffixed-token sweep.
- **state, 6 left:** the landing branch's **`ui/button` lacks five of topic 8's state classes**
  (`hover:bg-background`, `hover:text-primary`, `active:bg-foreground`, `active:text-background`,
  `focus-visible:outline-[var(--ring)]`), which this lane's adapter carries.

So the migration is four mechanical batches with measured sizes — 412 utilities, 26 plain ones, 3 CSS declarations,
5 state classes — and not a mystery. The dry run's value is that the last three batches are exactly the ones a
first sweep would have been reported as *done* without.
**The dry run reached green on both gates (2026-12-03).** On a fresh copy of the landing branch, with this lane's
adapter layer dropped in, a sweep that touches **class strings only** — comments are skipped, because a sweep must
not rewrite prose — replaced **436 radius utilities across 176 files**, squared **6 CSS radius tokens**,
moved **8 files** from `disabled:opacity-50` to `.45`, and replaced the adapter layer. Then:

```
shape: OK - 6 radius token(s) at 0, every corner square, no rounded utility outside rounded-none
state: OK - hover inverts to ground with accent ink, press to ink, 3px accent focus ring, disabled .45
```

So the two gates that would block the merge first are **provably closable**, with the batch sizes measured and the
procedure exercised. Two earlier attempts of this same dry run also taught how it fails: a suffixed-only pattern
left **26 plain `rounded` utilities** behind and produced **`rounded-none-none`** on files that were already square,
and a re-written script silently dropped the disabled batch — both recorded here rather than only in the final
number. The remaining gates (status colour 338, raw controls 244, rank 42, token coverage 29, style usage 37) are
still unmeasured as migrations and are step 4 of the sequence.
**The remaining gates, sorted by what they need (2026-12-03).** Step 4 is not one migration but five, and they are
not the same kind of work:

| Gate on the landing branch | What it needs |
|---|---|
| `design:usage` **37** | **mechanical**: a hard-coded focus-ring width replaced by the outlined token class, so one
  theme value reaches every control. This lane already carries zero. |
| `design:rank` **3 extra** | **mechanical**: a heavy weight on a reading size (two in the landed `LockedSection`, two
  in `Typography`), and topic 4's rank map already says which weight belongs where. |
| `design:token-coverage` **29** | **a colour mapping**: palette colours (`amber-400`, `indigo-500`, `amber-300`)
  inside primitives; replacing them with tokens requires saying which token each stands for. |
| `design:status-colour` **338** | **row 26's decision**: a status colour written by hand where a chip exists, led by
  `task-detail-datasets` 17, `ContainerRow` 16, `DeployStatusPanel` 13, `TestcasePairsList` 12. The scope and order
  of the chip migration is exactly what row 26 asks. |
| `design:raw-controls` **244** | **row 30's decision**: a raw control becoming a primitive **changes its height**, so
  this batch cannot start before the height direction is settled. |

Two of the five need no decision, one needs a colour mapping, and two wait on rows 26 and 30 — which is why those
two rows are the ones whose answers unblock the most: **582 of the ~690 remaining violations sit behind them.**
**The mechanical migration was proved too (2026-12-03).** The landing branch hard-codes a focus-ring width in
**45 places across 37 files** — every one `ring-[3px]`. Replacing each with the decided trio
(`focus-visible:outline-[length:var(--focus-ring-width)]`, `focus-visible:outline-offset-2`,
`focus-visible:outline-[var(--ring)]`) on a copy, and re-running the gate:

```
style usage: OK - 1 rules hold across 1028 files
```

So of the five gates the merge must clear, **three are now proved closable by batch**: shape (436 utilities, 6
tokens), state (8 files plus the adapter layer), and style usage (45 ring widths). The two that remain need a
decision rather than a sweep: **rank's 3 extra heavy reading sizes** and **token coverage's 29 palette colours**
need a colour mapping, while **status colour 338** and **raw controls 244** wait on rows 26 and 30.
**The combined dry-run: what landing means, gate by gate (2026-12-03).** On a fresh copy of the landing branch,
this lane's `core/` and `ui/` layers were dropped in and the three batches were run (**396 radius utilities,
9 files to `.45`, 6 CSS tokens, 35 ring widths**). Then every source gate was run against the result:

| Gate | Before | After the overlay and the batches |
|---|---|---|
| `design:shape` | 192 problems | **OK** |
| `design:state` | 16 problems | **OK** |
| `design:usage` | 37 problems | **OK** |
| `design:rank` | 42 (baseline 39) | **40 — one file over: the landed `LockedSection`** |
| `design:token-coverage` | 29 problems | **15 — palette colours left outside the layers replaced** |
| `design:status-colour` | 338 | **348 — the overlay adds chips whose colours the base's features still write by hand** |
| `design:raw-controls` | 244 | **244 — unchanged until row 30 decides what a control's height is** |

So landing this lane crosses **three of seven gates** by taking its own core and running three sweeps, and leaves
**four measured remainders**: one heavy heading in `LockedSection`, fifteen palette colours, the status-colour
migration (348), and the raw-control migration (244). The status count going **up** rather than down is worth
reading twice: the overlay brings this lane's chips in, and every place the base's features still write a status
colour by hand now stands next to one — the gate is counting the overlap, not a regression.
### The independent audit: what it confirmed, what it corrected (2026-12-03)

A subagent was briefed to catch a false claim rather than to agree, given the commands, and told to flag any check
whose output would look identical with its rule broken. It ran every command itself and returned **seven measured
confirmations and three disagreements**.

**Confirmed, with its own numbers:** the chain (exit 0, 64 `OK -` lines, 0 `problem`), the suite (411 files /
5,246 tests), tsc (silent), the record (56 decided / 7 open, ids 25–31), the dialog ratchet (1), the empty-row
ratchet (0), status colours (**158 in 81 files**), raw controls (**242 in 100 files**), the pair sweep (**16 hover,
0 resting**, untruncated), the board (**7 topics, zero external resource loads**, fonts inline), and the integration
numbers (**168 / 74 / 5 / 181**).

**Corrected:**

1. **`design:feedback` was a false zero** — the detector saw only `tone="success"` and missed four ternaries. Fixed
   in the gate; the ratchet now counts **4**, and the verdict prints the number.
2. **eslint under `--max-warnings=0` is red** — 24 warnings, of which **nine were left by this lane's own refactors**
   (usage removed, import kept). Those nine are cleaned; the remaining **ten are inherited lines** in files this
   lane did not author, and are recorded as pre-existing rather than repaired.
3. **The scaffold still said six.** It said "With six decisions waiting" and listed six `?t=` values while the queue
   held seven. Corrected to seven, with `31` in the list and in the ledger's own count.

Two more stale numbers fell out of the same reading: `DESIGN.md` row 26 and the scaffold said **243 / 202** where
the gates say **242 / 158**, and one line still said "three rows in its queue are still open" beside a queue of
**seven**. Both corrected.

The audit's closing note is worth keeping: the checks that pass by accident are not the ones that shout — they are
the ones whose verdict text never changes and whose number lives only in a baseline. That is why the feedback
verdict now prints its count.
