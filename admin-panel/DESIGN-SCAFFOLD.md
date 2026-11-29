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

Identity metadata that pages had put in the removed subtitle slot (team code and organisation, a user's meta line, a task's internal name, a submission's related records) now sits in the header's right side, which topic 13 allows for read metadata. Where identity finally lives is the `facts` slot, and topic 16 decides it.

## 3. Pieces by archetype

| Archetype | Slot | Piece | Decided by | State |
|---|---|---|---|---|
| dashboard | `state` | one verdict line before the counts | 14b-3 | applied on `/`; `ServiceStateCard` still draws its own 3px frame (topic 16) |
| dashboard | `chart` | the activity chart as the page | 14b-3, 14b-5 | applied |
| dashboard | `totals` | compact key strip | 14b-3 | recorded; `StatGrid` draws its own frame (topic 16) |
| dashboard | `children` | workbench, two equal trends, rail to its own content | 14b-5, 14b-6, 14b-7 | applied |
| list | `controls`, `count` | query layer, count stated once | 14c-1 layer; placement open | recorded layer; placement is 16 |
| list | selection | bulk bar above the rows, only while selected | 14c-1, then 22 | layer recorded; bulk model is 22 |
| list | rows | name+id cell, right-aligned sizes, one state chip, caption | topic 17 | partly applied (`dfe2c1b9`, `0bfdc3d2`); the rest is per-page |
| list | pagination | below the rows only when needed | 14c-1 layer; form open | 16 |
| list | empty | first-use empty, no-results, error | 23 | open |
| detail | `facts` | identity strip | 16 | open; still a hand-drawn 3px frame with no title |
| detail | `tabs` | record tabs | 16, 20 | open |
| detail | `sections` | cards | 15, then 16 | card decided 2026-11-29; interior placement is 16 |
| settings | `groups` | one card per scope | 15, then 16 | card decided; code now on `Card`, `CardHeader`, `CardContent` |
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
| 4 type scale | yes | **no**: `globals.css` still carries Carbon 12 x 1.2, and `design:tokens` pins that chain, so applying topic 4 needs the gate changed with it |
| 5 shape | yes | **partly**: `--radius` is 0, but `--radius-sm/md/xl` are 2/2/4 and 414 `rounded*` references remain |
| 6 elevation | yes | **partly**: tokens are 1px and 4px, but `ui/button` still draws 3px strokes; the card now reads `--shadow-hard` |
| 7 density, 9 motion | yes | yes (row and control tokens, one duration) |
| 8 state and focus | yes | partly: the focus ring and hover exist, the press/hover vocabulary is per-component |
| 10 dark mode | yes | **partly**: light and dark are complete, the control is a two-state toggle rather than the decided three |
| 11 logo, 12a/12b navigation | yes | not re-measured in this pass |
| 13 page frame | yes | yes, pinned by `design:frame` (2026-11-29) |
| 14b-1 to 14b-7 dashboard | yes | mostly applied on `/`; 14b-7 applied in `60b040f4` |
| 15 card | yes | applied in this step; 4 hand frames remain in `scripts/card-baseline.json` |
| 17 table anatomy | yes | partly applied |

## 5. Order of work

1. **16 placement** (next): where a block's actions, filters and counts sit, including the button and
   the filter row inside a card, which topic 15 deliberately left open. The four hand frames in the
   card baseline close here.
2. **18 dialog, 19 tooltip, 20 overflow, 21 feedback, 22 bulk, 23 states** in that order: each is a
   surface every page reuses, so each is applied once, not per page.
3. **Per-page exceptions**, one page at a time, against its archetype. A page may only be rebuilt
   after the pieces it waits on are decided and applied.
