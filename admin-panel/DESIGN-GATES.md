# Design gates — which ones bind, and which are no weight

**Status:** the classification the owner's reset of 2026-11-26 requires. `DESIGN.md` holds only his
decisions and starts empty, so a gate may not enforce a rule that is not in it. This file records
what each gate actually rests on, so no agent cites a passing check as if it were his decision.

**The rule.** A gate encodes a *constraint*, not a *design*. A constraint is legitimate when it
comes from the owner or from a published accessibility standard he has adopted. A design is
whatever he decides, and no agent-written gate may fix it in place while his topic is open.

## 1. Constraint gates — still binding, because the requirement is not a design choice

| Gate | Why it binds |
|---|---|
| `design:banned` | The owner banned the em dash and the middle dot from anything a reader sees. Measured, with a baseline of zero. |
| `design:tokens` (contrast half) | WCAG 1.4.3 and 1.4.11: text at 4.5:1, graphical objects at 3:1. An accessibility floor, not a style. It stays whatever palette he picks; only the values it measures will change. |
| `design:cards` | Topic 15 is decided (2026-11-29): the card's edge, offset, radius, fill and header rule are pinned, and the hand-drawn frames may only fall. The per-surface count is a ratchet against `scripts/card-baseline.json`. |
| `design:navigation` | Topic 12a's recorded anatomy: 190px expanded sidebar, group bars with marker and count that are not links, page links indented 17px with a chevron, the current page outlined 2px inset by 2px, and the narrow menu drawing the same bars. It measures the sidebar and item components and was falsified five ways. |
| `design:outline-chip` | Topic 3's default chip: a state reads as an outline chip with its dot, and no state pulls attention with motion. It measures ten state surfaces: the contest status, the service strip, the deployment phase, the security verdict, the backup schedule state, the restore statuses, the lane queue states, the testcase verdict, the certificate flags and the worker lag. Falsified nine ways. |
| `design:block-action` | Topic 16b is decided (2026-11-29): a block's secondary action sits in a row above its card, right aligned and outside it, and no action goes back into a card bar. It measures `BlockActionRow`, the env section that first uses it, and every `aside={<Button` in the tree. Falsified four ways. |
| `design:empty-slot` | The companion of 23a-copy, measuring the component rather than the words: a table's empty slot must hold the shared surface, not a paragraph or a div a page wrote for itself. Four tables were migrated onto it; falsified twice (a paragraph and a div). |
| `design:empty-row` | Topic 23a-copy is decided (2026-12-01): the empty row states the absence and nothing else — one sentence, then the control where the page offers one. It measures the archetype, the table's own fallback, and that the removed key is gone from both dictionaries; a ratchet holds the 31 empty states still carrying an explanation and may only fall. Falsified five ways. |
| `design:voice` | Topic C1 is decided (2026-12-01): dry and factual. A state states a fact and stops — no second person in either language, no exclamation, no "please" in a procedure. It measures every string in both dictionaries. Falsified four ways, the Thai one catching a class of string the English-only pass had missed. |
| `design:narrow` | Topic 23g is decided (2026-12-01): a row that no longer fits becomes one card with the identity first and its facts after it, with no labels; hideOnMobile still removes a column. It measures the narrow renderer only, so the desktop sortable header keeps its labels. Falsified three ways. |
| `design:dense` | Topic 23f is decided (2026-12-01): density never buys height by deleting a fact — a cell with two facts stacks them inside the row on the compact variant, and no cell hides a fact when compact. It measures the shared cell, refuses any `density:hidden` in the components, and holds the first consumer (the team members row). Falsified three ways. |
| `design:bulk-bar-size` | Topic 22a is decided (2026-12-01): the bar is 44px, the count is a square chip on the accent with its noun beside it, and topic 22's placement still holds (sticky and opaque). It also measures that no caller keeps the old sentence prop. Falsified six ways. |
| `design:stale` | Topics 23e and 23e-strip are decided (2026-12-01): the age of a read sits in a strip above the rows and that strip is drawn as a ticket stub — the age on the stub in 10px letterspaced bold, a dashed perforation, the note on the body, the refresh as the tear-off. It also measures that staleness never claims an alert role, because a stale read is not a failure. Falsified four ways. |
| `design:denied-surface` | Topics 23d, 23d-copy, 23d-where and 23d-page are decided (2026-12-01). It measures four things: the block denial (header kept, three redacted rows, the keyhole mark as geometry), the page denial (veil at 72%, stamp at -6 degrees on the hard offset), the words (one phrase in both dictionaries, read through one hook, never spelled in a component), and the reveal rule (a route that exists but is withheld throws `RouteDeniedError` and the boundary draws the veiled page, while a route that does not exist stays a 404, and a restricted field never grows a denial block). Falsified eleven ways across four scripts. | Topic 23d is decided (2026-12-01): a block the reader may not see keeps its header, draws three redacted rows, and carries the mark as geometry (a keyhole in a square plate with the key beside it); the words arrive from the caller and are decided on their own row. It measures the shared surface and its three tests, and refuses an icon, a lost redaction and any sentence about the permission. Falsified four ways. |
| `design:error-surface` | Topics 23c and 23c-copy are decided (2026-12-01): a failed read keeps the block's frame and states its title and its action in the centred surface, with no second sentence; a page that must carry the server's message puts it in the title. It measures the shared surface and the two pages that used to pass a description. Falsified three ways. |
| `design:loading` | Topics 23b and 23b-t are decided (2026-12-01): a reading block keeps its table header with skeleton rows in the body, and those rows are a shimmer sweep that collapses under reduced motion. It measures the shared placeholder, the keyframe and class in the stylesheet, the reduced-motion rule, and that an empty block still renders its header (topic 23a). Falsified three ways. |
| `design:selection` | Topic 8's decided mark, with the consumer topic 22 gave it: a checked row carries the 2px accent outline inset by 2px, drawn from one constant. It also measures that the keyboard cursor keeps its own quieter mark, because a cursor is not a selection, and that no table list tints a checked row itself. Falsified three ways. |
| `design:empty-state` | Topic 23a is decided (2026-11-30): an empty block keeps its table, so the header stays and the emptiness is stated in the table's own first row. It measures `ResponsiveTable`'s empty branch and the row that spans the columns; the words in that row are the copy track (row 23a-copy) and are deliberately not measured here. Falsified three ways. |
| `design:bulk-bar` | Topic 22 is decided (2026-11-30): the selection bar sits above the block at page level, held to the top while the rows scroll, on an opaque ground. It measures the shared bar and the six lists that render it, refusing a bar inside a card, a translucent sticky bar, and a bar without its z-order. Falsified five ways. |
| `design:feedback` | Topic 21 is decided (2026-11-30): an action reports through a corner snackbar with pending, success or failure, and a reversible action carries its reversal on that snackbar. It measures the shared hook, the first consumer (the reversible admin toggle, whose undo restores the previous state), and a ratchet of the success strips still drawn inside a block (now one: the bulk-edit dialog). Falsified five ways, and the strip rule by a direct probe that turned the gate red. |
| `design:record-verbs` | Topics 20 and 20a are decided (2026-11-30): a list row states no mutating action, and the one action that removes a record sits in a danger zone at its end. It measures the contests list and row, the record layout, the danger zone, and holds a ratchet of the 11 lists that still carry row actions (it may only fall as their pages come up). Falsified five ways. |
| `design:tooltip` | Topics 19 and 19a are decided (2026-11-30): only an icon-only control carries a tooltip, its words are its accessible name, and the popup is an outline panel on the card surface with no arrow, opening below the trigger and aligned to its left edge at a 6px offset. It measures the primitive and refuses a tooltip on a labelled button or an icon-only button with no name. Falsified six ways. |
| `design:dialog` | Topics 18 and 24 are decided (2026-11-30, 2026-12-02): a dialog takes its width from the job it does — confirm 448, editor 672, worktable 1024 for a wide data surface — one footer bar, and no dialog sizes itself. Falsified on each of those rules. | Topic 18 is decided (2026-11-30): the width follows the job — a confirmation opens compact (448px), an editor wide (672px) with two columns — and one footer bar states the consequence on the left with the actions on the right. It measures `Dialog`'s two widths, the footer bar, the group editor that first uses them, and holds a ratchet of the 26 dialogs still sizing themselves (it may only fall). Falsified five ways. |
| `design:dashboard-summaries` | Topic 14b-5a is decided (2026-11-30): the dashboard states row 14b-5's ten summaries in the recorded order, the five that duplicated the rail or replaced them stay dropped, and the one that cannot be counted without flooding the audit trail is explained rather than faked. It measures the page, the judge-queue count and the dictionary keys, and was falsified five ways. |
| `design:counts` | Topic 16a is decided (2026-11-29): urgency-sorted counts, no reference column, a trend only from at least two stored points, every row openable. It measures `CountsTable`, `Sparkline`, the stored-interval series in `patching-read-trends`, and the two pages that attach them: the security overview and the patching page, which may not state a count as a big number. Falsified eleven ways. |
| `design:row-anatomy` | Topic 17's row rules: one outline state chip with its dot, a date range stated without icons, and a flag stated once. It measures `StateChip` and the six lists it now serves: contests, admins, audit, patching, people and submissions, including the score that must stay a number. Falsified nine ways. |
| `design:captions` | Topic 17 is decided (2026-11-27): every list table carries a caption naming what it holds. All eighteen have one in both languages, so the baseline is empty and any new uncaptioned table fails; the list may only stay empty: a new uncaptioned table fails, and a baseline entry that gains a caption fails until it is removed. Falsified four ways. |
| `design:identity` | Topic 17's name-and-id rule with the owner's 2026-11-29 amendment to row 7 (an identity row is 40px). It measures one shared cell, the name above the reference in both branches, the amended value in `DESIGN.md`, and five lists using it with no id-first column. Falsified eight ways. |
| `design:darkmode` | Topic 10 is decided (2026-11-27): three states, System default, an explicit choice remembered and outranking the OS. It measures the model (the stored value includes system), the pre-paint script's OS fallback, the three-option control, the header cycle and the settings placement. Falsified six ways. |
| `design:logo` | Topic 11 is decided (2026-11-27): the current silhouette, no badge fill, the accent draws the hexagon and the glyph, maroon in light and pink in dark. It measures the component, the served icon against its brand source, the accent pair and the three places the mark appears. Falsified five ways. |
| `design:state` | Topic 8 is decided (2026-11-27): an inversion, never a movement. It measures the button and input primitives and refuses a moving hover, an ink focus ring or a .50 disabled state anywhere. Falsified five ways. |
| `design:shape` | Topic 5 is decided (2026-11-27): every corner square, so shape carries no meaning. It measures every radius token, every `border-radius` in the stylesheet, and every class token in the source; `rounded-none` is the only value it accepts. Falsified four ways. |
| `design:elevation` | Topic 6 is decided (2026-11-27): one 1px rule plus a 4px hard offset, offset colour per mode. It measures the three primitives, the table and the mobile card, refuses any 3px stroke, and holds a shrinking allowance for overlay surfaces still on topics 18 and 20. Falsified six ways. |
| `design:placement` | Topic 16 is decided (2026-11-29): the query and count ride a page band, identity facts ride a band under the tabs, cards hold content only, the pager sits below the block at page level, and the list action is the page's. Falsified seven ways (query removed from the band, facts reverted to a frame, pager moved inside the card, create drawn in the list, action removed from the page, pager centred, a control in a card header), and the tab's save published into the record header rather than drawn in the body (ten mutations, each exit 1). |
| `design:frame` | Topic 13 is decided (2026-11-27): full width, 16px content inset, one title, no subtitle, and the first block 20px below the header. It measures the three surfaces and the shell that carries the inset, and was falsified five ways (max-width, 24px gap, subtitle slot, inset removed, inset broken at a breakpoint). |
| `design:dictionary` | Copy parity between English and Thai, and copy with no reader: a key added to one language and forgotten in the other shipped an English string under a Thai page, and a string whose only reader was removed stayed for ever. The orphan rule is a ratchet, not a verdict, because a dynamic access can still reach a leaf the grep cannot see; falsified by adding a key to one language and by leaving a key with no reader. |
| `design:record-state` | The record's own shape: **56 decided rows each carrying a value and a date**, and the open queue holding the rows that are still the owner's. It is the gate that fails when a decided value is edited without a new date, or when a queue row is quietly moved into the decided table; falsified by removing a date from a row and by moving an open row into section 1. |

### The chain the audit found incomplete (2026-12-02)

Nine gates existed as scripts and were reachable from no `design:` alias, so they had been written and
then dropped: page archetypes, page inventory, page modes, mode readiness, raw controls, status colour,
style usage, token coverage and type rank. All nine are in `design:constraints` now. Three of them caught
defects in the work of the very session that wired them — an off-ladder type size, a raw control in a
boundary, and a heavy weight on a reading size — which is the argument for wiring a gate rather than
trusting that its presence means it runs.

### Every gate has been seen to fail (2026-12-02)

A gate counts only once it has failed on a dead input. The suite now has forty-eight `design:` aliases
in `design:constraints`; forty-seven are gates and every one of them has been run against a mutation
and observed to exit 1 before being trusted, then restored and observed to exit 0. The forty-eighth
alias is `design:report`, which prints the panel's state and is not a gate.

The controls are kept as throwaway scripts in the session scratch directory, because a probe is not
part of the product; what survives is this record of what each one proved. The shape of each control:

| Gate | What was broken to prove it fails |
|---|---|
| `design:archetypes` | a fixture tree whose declared route renders the wrong archetype |
| `design:inventory` | a fixture page that renders a surface with no inventory row |
| `design:modes` | a fixture tree whose stylesheet has no mode selector |
| `design:controls` | a raw `<button>` added to a non-primitive component |
| `design:colour` | a status colour written by hand on a component that has a chip |
| `design:usage` | a focus ring width typed in pixels |
| `design:token-coverage` | an off-ladder `text-[13px]` |
| `design:rank` | a heavy weight on a reading size |
| `design:pair` | a background and the text a variant puts on it, measured as a pair |
| `design:control-height` | the panel now carries two control heights; this gate refuses a third |
| `design:cards` | a surface drawing the hand frame instead of using Card |
| `design:decided` | the recorded radius and the recorded motion duration each drifting |
| `design:banned` | an em dash inside a component string |
| the remaining thirty-six | each broken in its own way, recorded when the gate was written |

This paragraph is the answer to "is the gate doing anything": a gate whose failure has never been
seen is a green light with an untested bulb.


## 2. Gates over an open topic — must not fail the build while the topic is undecided

These measure something the owner has not chosen yet. They stay runnable so a topic can be measured
when he decides it, but they may not block a commit, because a failure would only say "this does not
match a rule nobody made".

| Gate | Rests on | Becomes binding when |
|---|---|---|
| `design:tokens` (type + radius half) | pins topic 4's major third (10.2 / 12.8 / 16 / 20 / 25 / 39.1 at a 16px root) and topic 5's square radius, both decided; the gate moves with a decision, never ahead of it | topics 4 (type) and 5 (shape), both recorded |
| `design:usage` | a 3px focus ring from `--focus-ring-width`, an agent's state vocabulary | topic 8 (state and focus) |
| `design:token-coverage` | "a primitive must use a token", plus the same ladder | topics 1–5 settled into tokens |
| `design:rank` | weight ≙ rank: 800 page, 700 block, 500 read | topic 4 (type scale and weights) |
| `design:pair` | `bg-primary-surface` with `text-primary-foreground` at 1.75:1 in light (resting); a dark `--secondary` forced near white (dark arm); `hover:bg-background` with `hover:text-background` at 1.00:1 (hover arm); and the section card chip put back on `text-muted-foreground` over `bg-accent`, 1.42:1 |
| `design:control-height` | a fresh file carrying an 44px field shape, which the baseline does not name | topics 7, while queue row 30 is open | topics 3 and 8, through the surface pairs |
| `design:modes`, `design:modes-per-page` | that four visual modes exist at all, and both densities | topic 10 (dark mode) and topic 7 (density) |
| `design:colour` | "colour means state, nothing else" — sourced from a gate's own docstring, never from him | topic 3 (status colours) |
| `design:controls` | that every raw control must use a primitive | topic 15/17 once the primitive set is his |
| `design:archetypes` | a fixed set of six page archetypes and a route registry | topics 13–17 (page frame, contents, layout, lists) |
| `design:inventory` | that every page is documented against those archetypes | same |

## 2b. Type rank and the rubber stamp (sanctioned, 2026-12-02)

The type-rank gate forbids a heavy weight on a reading size, and the stamp the owner chose in the 23d-page
render is 25px bold. The render wins: `DeniedPage` is listed in the gate's own sanctioned map with that
reason, the same shape §2a uses for the colour conflict. The boundary title in the error page was mine, not
his, so it takes the page step with no heavy weight instead of asking for an exception.

## 2a. Open conflict: the status-colour gate against topics 3 and 8 (needs the owner's word)

Measured 2026-11-30, and the same run repeated against the session's start commit `60b040f4` to separate
what was inherited from what this lane introduced:

| Gate | At `60b040f4` | Now | What changed |
|---|---|---|---|
| `design:colour` (`scripts/__check_status_colour.mjs`) | 18 files over, total 194 (baseline 189) | 21 files over, total 204 (baseline 189) | this lane added `src/components/core/StateChip.tsx` (4) and `src/components/ui/button.tsx` rose to 13 where the baseline allows 8; the patching panel's 2 and the audit toolbar's 1 came out |
| `design:controls` (`scripts/__check_raw_controls.mjs`) | 20 files over (baseline 154) | 21 files over, total 243 (baseline 154) | no file this lane touched was added; the contest rows stopped counting one |

Both were already red before this lane started, so neither is a regression of a green gate. But two of
the colour-gate hits come from decisions the owner made:

- `StateChip` is a core primitive whose only job is to render a state, which is exactly what the gate's
  own comment reserves the status colours for; the gate's allow-list names StatusBadge, StatusPill,
  Badge and InlineAlert but not StateChip, because topic 3's outline chip did not exist when the list
  was written.
- `ui/button.tsx` names the accent ink for hover and press, which is topic 8's decided inversion; the
  gate counts `hover:text-primary` as a status colour because it matches the same token.

Adding either to the gate's allow-list is **re-pointing a gate**, which the protocol puts in Tier C:
it may not be done without the owner's word. The alternatives are equally his to weigh: register the
two files as sanctioned renderers, or change the code so the accent is not named through a status
utility. Neither has been done, and nothing was suppressed or baselined upward.

## 2c. The gates were not as falsified as this record said (2026-12-03)

A second independent auditor was briefed to break the rule **in the way that matters** on a copy of the lane, and
to report any gate that still printed OK. **It tested 18 gates: 3 were blind to the reference mutation and 14 more
were blind to a plausible bypass. Only `design:raw-controls` held every mutation it tried.**

That withdraws the sentence this file has repeated — *every gate has been seen to fail* — and replaces it with the
true one: **every gate has been seen to fail on the one mutation I chose; the detectors reach less far than the
rules they stand for.**

| Gate | The bypass that stayed green |
|---|---|
| `design:chain` | `bun scripts/__check_stale.mjs || true` — the alias exists, the chain lists it, and a shell operator silences it |
| `design:feedback` | `tone={"success"}` — a double-quoted string inside braces |
| `design:dialog` | `className='…max-w-xl'` in single quotes, and **changing the width of an already-baselined file** (the ratchet pins files, not widths) |
| `design:control-height` | a control at `h-8` — the detector only knows `h-11` |
| `design:denied-surface` | an early `return null` above the surface — the detector reads strings, not reachability |
| `design:pair-contrast` | a pair assembled across two literals through `cn(...)`, and backtick strings, which the scanner never reads |
| `design:token-coverage` | `bg-[#7a2439]` — arbitrary and bracketed values are excluded by design |
| `design:type-rank` | `text-[17px] font-[700]` — only named steps and weights are measured |
| `design:style-usage` | `outline-[3px]` — a 3px focus ring written as an outline |
| `design:status-colour` | a solid `bg-warning` — only `text-*` and `bg-*/alpha` forms are counted |
| `design:tooltip` | `tooltip` after an `onClick={() => …}` (the tag regex stops at `=>`), and `iconOnly={false}` seen as truthy |
| `design:selection` | a tint appended beside `ROW_CHECKED_CLASSES` in the file that carries them — the file is skipped whole |
| `design:loading` | `animation: none` in CSS while the shimmer strings remain |
| `design:error-surface` | an extra error sentence beside the guarded one |
| `design:stale` | a `disabled` element that still carries `onClick={onRefresh}` |
| `design:empty-row` | a sibling `<p>` explaining the emptiness beside the surface |
| `design:record-state` | a decided row with a date and an **empty Value** |

**Two are fixed in this step, each falsified with the audit's own bypass:** `design:chain` now requires every gate
alias to run **exactly** its script (no `||`, no `;`), so a gate cannot be silenced with one word; and
`design:feedback` now parses the `tone` value as JSX reads it — a quoted string or a balanced brace expression — so
`tone={"success"}` and `tone={'success'}` are both seen.

### Four detectors widened, each falsified with the bypass that beat it (2026-12-03)

The second audit's backlog is being worked from the top. Four gates now reach the rule rather than the spelling of
it, and each was falsified with the auditor's own mutation rather than with a friendlier one:

- **`design:dialog`** reads any `max-w-` on a dialog's opening tag (single quotes, backticks and `cn(...)` alike),
  and its baseline now records **the width each file states**, so a baselined dialog that changes width is a rise
  rather than silence. Falsified twice: `className='sm:max-w-xl'` on `UserModal` fails, and `ShortcutOverlay`
  changed from `max-w-xl` to `max-w-5xl` fails naming both the file and the new width.
- **`design:token-coverage`** counts arbitrary colour values — `bg-[#7a2439]` reaches the same pixels a token
  would — inside the primitives. Falsified by appending exactly that to `core/Card.tsx`.
- **`design:style-usage`** counts a 3px focus ring whatever utility draws it, so `outline-[3px]` is no longer
  invisible beside `ring-[3px]`.
- **`design:status-colour`** counts a **solid** state fill (`bg-warning`) as well as the tinted form, while
  excluding the primitives, where topic 3 and topic 8 asked a status colour to live. Falsified with a solid
  `bg-warning` planted in a feature (**caught**) and a solid `bg-primary` in the same file (**correctly ignored**, because
  the accent is an action fill, not a status).

The status-colour ratchet was **re-based** on the widened rule: **178 → 158 across 81 files**, lower in total
because the primitives left the count, but nine feature files now carry hits the old rule could not see. A ratchet
that rises must say why; this paragraph is the why.

### Three more detectors widened, each falsified with the bypass that beat it (2026-12-03)

- **`design:tooltip`** reads `<Button>` tags with braces and strings balanced, so a prop after `onClick={() => …}`
  is no longer behind the first `>`; and `iconOnly={false}` is read as false rather than as the word. Falsified
  twice: a tooltip after an arrow function on a labelled button **fails**, and `iconOnly={false}` beside a tooltip
  **fails** as a labelled button carrying one.
- **`design:selection`** now catches the constant plus a tint in one expression — the exact bypass — while no longer
  flagging a control whose own mark is a checkbox (`role="checkbox"` / `aria-checked`). Falsified by appending
  `+ ' bg-primary/10'` to `ROW_CHECKED_CLASSES.join(…)` in `UserTable`: **fails, naming the file**.
- **`design:control-height`** counts a control that states **any** own height (32, 40 or 48), not only `h-11`. The
  baseline now carries `notForty` — five files whose controls are not 44px — and falsified by adding an
  `h-8` input to a user table: **fails, naming the file**.

One thing the widening surfaced and did not settle: `ContainerRow` draws its own selection checkbox instead of
the shared `SELECTION_CHECKBOX_CLASS`; the refined rule now scopes itself to rows, so it does not count that. It is
recorded here as a centralisation finding for the next pass rather than silently exempted.

### Three more detectors widened: stale, loading, record (2026-12-03)

- **`design:stale`** reads the refresh control's element, not its text: a `disabled` button carrying
  `onClick={onRefresh}` no longer passes. Falsified by putting `disabled` on the strip's button — **fails**, naming
  the disabled tear-off.
- **`design:loading`** requires the shimmer class to actually run the sweep, not merely keep its name: a CSS
  `animation: none` fails even though every string the first version checked is still present. Falsified with exactly
  that mutation.
- **`design:record-state`** requires a decided row's **value cell** and a real date in its date cell, not merely a
  date somewhere in the line. Falsified by inserting a row with a date and an empty value: **fails, naming row 99**.

### Three more detectors widened: rank, error surface, denied surface (2026-12-03)

- **`design:type-rank`** counts the pair written as arbitrary values — `text-[17px] font-[700]` — not only the
  named steps and weights. Falsified by appending exactly that pair to `core/Card.tsx`: **fails, naming the file**.
- **`design:error-surface`** counts the **rendered** description (a value inside JSX braces), requires exactly one,
  and requires it inside the non-error guard. Falsified by adding an error-only second sentence: **fails, naming
  the two renders**. The rule distinguishes *rendered* from *named in the prop type*, which the first version could
  not.
- **`design:denied-surface`** refuses an early `return null` above the surface's own return. Falsified with
  `if (rows === 3) return null;` above the render: **fails, saying the block can hide itself**.

### The last two blind gates are closed (2026-12-03)

- **`design:pair-contrast`** reads backtick literals as well as the two quote styles, and assembles the classes of a
  `cn(NAME_A, active && NAME_B)` call from its simple string constants, so a pair split across two literals is
  measured. Falsified with the auditor's own split: two constants joined by `cn(...)` report **1.42:1 in light and
  1.44:1 in dark**. The core scope now measures **79 assembled pairs** (up from 65) and clears them all.
- **`design:empty-row`** counts a sentence stated **beside** the empty surface, not only a `description` prop.
  Falsified with an `EmptyState` followed by a paragraph saying to create an item: **fails, naming the file**.

With these two, **all eighteen mutations the second auditor used are now seen by their gates.** The three
centralisation findings are recorded separately for the next pass.

The other fifteen are the backlog this section exists to track: each needs its detector widened to the rule rather
than to the spelling the code happens to use today, and each gets falsified with the bypass above before it counts.

## 3. What this means in practice

- `bun run design:check` no longer claims to be the gate that decides whether a UI change is
  acceptable. It runs the constraint gates, and it *reports* the rest as measurements.
- A measurement is still worth running: it is how a topic's options get their numbers, and it is
  how the cost of an undecided surface stays visible instead of being forgotten.
- When the owner decides a topic, the gate that measures it moves into §1 in the same commit that
  records the decision. That is the only way a rule becomes binding.

## 4. Never

- Never report "gates pass" as evidence that a design is right. The constraint gates passing means
  the accessibility floor holds and the two banned characters are absent, nothing more.
- Never let a measurement gate fail a build while its topic is undecided. A red build for an
  undecided topic teaches agents to weaken the gate, which is how the invented rules survived the
  first time.
### The whole-app claim was withdrawn and re-measured (2026-12-03)

An earlier note said the pair rule, run over every component, found zero pairs below 4.5:1. That measurement
was taken with the gate before its three blind spots were fixed, so the claim was not evidence. Re-measured
with the corrected gate it reads:

- **0** pairs below 4.5:1 in the primitive layer, where the chain measures it.
- **37** pairs below it across the rest of the app, almost every one a hover that fills a row or menu with
  `--accent` (the brand maroon) while the label keeps its resting colour: 1.92:1 for ink, 1.42:1 for muted,
  1.09:1 for the warning colour.
- **23** of those were repaired by giving the hover state the accent's own foreground, which is legibility and
  not a new look: the fill stays exactly where its author put it. **19 remain**, all inside class strings that
  are composed conditionally (`cn(base, active && ...)`), where a scripted edit would guess and a visual state
  is not something to guess.

Two questions follow from that, and both are the owner's: whether a hover should fill a row with the brand
maroon at all, since topic 2 reserves it for the primary action, links and the focus ring; and whether the
remaining 19 should be finished as a counted ratchet. Neither is decided here.
### The repaired instrument was falsified again (2026-12-03)

After the gate was repaired for its three blind spots, the repair itself was given a control: a chip put back into
the exact shape it used to miss, a double-quoted className naming its size (text-xs) before its colour
(text-muted-foreground) and filling with bg-accent. The gate exits 1 and names 1.42:1. An instrument is only
worth what its last failure says about it.
### The resting pairs are now zero across the app (2026-12-03)

Re-measured with PAIR_SCOPE=all after two more fixes: the attachments chip on the datasets block put its count on
the accent's own foreground, and the unsaved-restart chips dropped their tint from 15 to 10 per cent, which is
the change that took warning ink from 4.28:1 to above the bar.

The count of failures is 16, and every one of them is a HOVER pair: ten ink-on-accent, four maroon-on-accent,
two accent-foreground on a partly transparent accent. Nothing at rest fails anywhere in the app, which means the
rest of the surface is legible without waiting for the hover question to be answered.
### Reproducing the app-wide measurement (2026-12-03)

The chain measures the primitive layer. The wider reading is one command, and it prints the failures it finds
rather than a summary: `PAIR_SCOPE=all bun scripts/__check_pair_contrast.mjs`. It exits 1 today, because 16 hover
pairs are below the bar, and that exit is the honest state: the resting surface is clean and the hover states
wait on queue row 29. Nothing in the chain depends on that command, which is why the lane stays green while the
question is open.
### The kitchen sink found a control that looked editable (2026-12-03)

A page with every variant of every primitive side by side showed a disabled field identical to a live one: the
shared field surface in `fieldStyles.tsx` was the one place that never carried topic 8's disabled rule, while the
Input adapter and the select did. The pair is now on the shared surface, and the render shows the disabled input
faded with its label grey, distinct from both the live and the invalid one.

That page is worth rebuilding rather than remembering: a variant can be legible in its pair and still lie about
its state, which is what no colour gate measures.
### Three kinds of mock error, all found by looking (2026-12-03)

The comparison instrument has produced three false alarms, and each is worth naming so the next renderer does not
repeat it:

1. **A pinned width.** A variant that sets its own width imitates an overflow the panel does not have; the mock
   must be fluid unless the width is the question.
2. **A missing provider.** A component that reads the dictionary draws blank without the provider, which looks
   exactly like a component that renders nothing; the shell now publishes it.
3. **An invalid prop.** A chip asked for a tone outside its union (`danger` where the union says `destructive`)
   renders with no tone classes at all, so it looks like a broken colour rather than a broken variant. The
   kitchen sink now uses the real union, and the five chips render green, amber, grey, peach and blue.

The dark invalid border was measured the same way rather than judged by eye: it is #f5b9a4, the dark
`--destructive`, so the impression of an olive border in a scaled screenshot was the screenshot's, not the
field's.
### The gate list, the chain and the disk agree (2026-12-03)

Three things claim the same forty-nine gates: this document, the `design:constraints` chain, and the scripts
directory. They were reconciled rather than assumed, through the alias, because the three spell a gate differently
(`design:banned` in prose and in the chain, `__check_banned_characters.mjs` on disk):

- **49 aliases, 49 scripts, 49 names in this document.**
- **No script is unreached by the chain** (the reachability test in `tests/design-gate-controls.test.ts` says the
  same thing from the other side).
- **No chain alias runs a script that does not exist**, except `design:report`, which is the reporter and names no
  check.
- **No gate named in this document is missing from the chain.**

A first attempt at this audit compared file names with alias names and reported fourteen mismatches that were
spellings, not gaps; the reconciliation through the alias removed all of them. That is the fourth instrument error
of the session, and the same lesson: a comparison has to resolve what it compares.
### The status-colour ratchet was overstated, and is now true (2026-12-03)

The gate counted 202 status colours in 106 files. Two of its own rules were wrong, and fixing them lowered the
count by 24 without a single edit to a component:

- **The decided renderer was missing from the allow-list.** `StateChip` is the component topic 8 chose for a state,
  and the gate counted the four colours in its own tone map as debt.
- **State-prefixed colours were counted as status.** `hover:text-primary` is interaction feedback that topic 8
  decided on purpose (hover flips the fill to the ground with accent ink). Twenty of the twenty-four were exactly
  that: the decision itself looked like debt.

The ratchet then read **178 in 97 files** and its baseline was lowered to that (the widened rule later re-based it to **158 in 81**, see the note below), and the gate was falsified in the new
shape: a plain `text-warning` outside an allowed file exits 1 with `baseline allows 0`. The remaining 178 (at that time) are the
real question queue row 26 asks, because every one of them is a status colour written by hand where a chip exists.
### The record-verb floor was checked against the routes (2026-12-03)

The gate keeps eight row-action carriers and says each has a reason. Those reasons were verified rather than
repeated:

- **Five are sub-tables inside a record** — questions and participants inside the contest record, datasets inside
  the task record, env rows inside the settings page, registry rows inside the services page. Topic 20 governs what
  a LIST row states; a sub-table inside a record is not a list row.
- **Three are lists whose record route does not exist.** Checked against the route tree: there is no
  `administration/admins/[id]`, no `administration/groups/[id]` and no `infrastructure/containers/[id]`. A verb has
  nowhere to move to, so the floor is not laziness but the absence of a destination, and creating a record route is
  a new public surface, which is the owner's.

So the eight are a floor with a reason each, and the number cannot fall without a decision about new routes.
### The identity-row number was withdrawn (2026-12-03)

An earlier note said an identity row measures 48.5px against the decided 40. Two attempts to measure it did not
agree with each other: the first composed the cell by hand inside a table, which is not how a list renders it, and
the second read the wrong elements through the shared table (both densities reported the same height, which is the
signature of a selector catching something other than the rows). The number is withdrawn from queue row 30, which
now says the 40 is unchecked rather than contradicted.

What survives measurement is what a page rendered and printed itself: the shared field surface at 36px, the Input
adapter at 44px, the native selects at 44px, the selection bar at 58px, and every Button size at 44px — the last of
which is code, not a measurement, and is why topic 22a's 32px action has never existed.
### The height tokens are declared and never read (2026-12-03)

`design:decided` pins `--row-height: 32px` and `--control-height: 32px`, and both values are correct. A grep for
their consumers returns nothing: **no component reads either token**. The rendered heights are 40 (the list row
constant), 36 (the shared field surface) and 44 (the adapter, the selects and every Button).

That is why the target table said topic 7 was applied: one gate proved the declaration, and the declaration was
read as proof of the rendering. The token gate is doing its job; the chain simply has no link between a token and a
component that consumes it, and the height gate now reports the consumer count so the gap is visible:
`read by 0 (--row-height) and 0 (--control-height) component(s), so the decision is declared and not taken`.
### Which inert tokens are debt and which are documentation (2026-12-03)

Four tokens the record pins are read by no component: `--row-height`, `--control-height`, `--stroke` and
`--radius`. That uniformity hides a distinction that matters:

- **`--stroke: 1px` and `--radius: 0px` are documentation.** Their effect is carried by Tailwind's default border
  width and by `rounded-none`, both of which render exactly what the token says. The token states the rule; the
  utilities keep it.
- **`--row-height: 32px` and `--control-height: 32px` are debt.** The rendered heights are 40, 36 and 44, so the
  token states a rule the panel does not keep, and a gate that pins the token reads as proof that it does.

The line is not "is the token read" but "does the rendering agree with it". The height gate now reports the consumer
counts for the two that matter; the other two are recorded here as sanctioned inertness rather than a finding.
### Topic 8's states, measured from computed style (2026-12-03)

The decision has five states, and a class string can name all of them while the browser applies none — the same
trap the control height fell into. Measured from `getComputedStyle` on real elements:

- **disabled opacity 0.45** on a button and on a field (the decision says .45).
- **checked row: 2px outline at -2px offset**, in the accent (122, 36, 57), which is exactly the decided
  "2px accent outline inset by 2px".

So the state vocabulary is taken, not merely declared, which matters because topic 8 is the vocabulary every
control in the panel leans on.
### The three dialog widths, measured (2026-12-03)

The decision says 448 for a confirmation, 672 for an editor and 1024 for a worktable, and the class map says the
same. A measurement of the rendered dialog at a 1400px viewport returns exactly **448.0, 672.0 and 1024.0**, with all
three the same height because their bodies are the same. So the width rule is taken, not merely declared.

The measurement itself needed a frame delay: the effect runs when the body mounts, before the portal content is
committed, so the first query found no dialog and printed "no dialog found". That is the seventh instrument
detail of the session, and the same lesson: ask the thing that exists.
### Every fix that depends on a compiled rule, checked in the production bundle (2026-12-03)

The fixes of this session either change source or change a rule the build has to emit. The bundle was rebuilt and
read back: **eleven of eleven present, none missing** — the primary and destructive surface fills and their
foregrounds (the two invisible buttons), the accent foreground (the count chip), the disabled opacity and the
aria-invalid border (the field fixes), the density variant, the shimmer, the square corners and the hard offset.

That closes the loop the session opened: a class that emits nothing is invisible no matter how correct the source
looks, so every fix was verified where a reader would actually meet it.
### What the comparison harness cannot show, and why (2026-12-03)

The board renders what the panel is made of, not the whole panel. Three surfaces cannot be drawn there, each for
a reason worth writing down so the next renderer does not mistake a red banner for a broken page:

- **The login page** is a client component that imports the server actions module; the harness shims the router,
  not `@/app/actions/*`, so the bundle cannot resolve them. Its parts are all verified primitives (`Card`,
  `Input`, `Button`, `Stack`, `Text`, `AuthBackground`, `LogoMark`) and its own unique content is copy the
  dictionary gate checks.
- **The command palette** imports entity searchers that reach the database, for the same reason.
- **A page whose data arrives from Prisma** needs a server render, which a static comparison page is not.

So the honest statement of coverage is this: the comparison proves the design system's components and their states,
and the pages built from them are covered by the gates that read their source. Neither instrument alone is the
panel; together they are why a claim in this record can be checked.
### The kitchen sink after the day's edits (2026-12-03)

Re-rendered after the field consolidation, the five select fixes, the settings-page fix, the bar growth and the dialog sheet change: every button variant, the five chips, five pills, badges, four alert tones, five field states, the skeleton and the tooltip render as before, and the two disabled states fade as they should. A page that is rebuilt after every change is how a fix stops being a risk to its neighbours.
### Direct `fetch` from a component: measured, classified, pinned (2026-12-03)

CLAUDE.md says a client call goes through `apiClient`. Measured: exactly **two** components call `fetch` directly. `SubmissionActionBar` downloads a zip **blob**, which `apiClient`'s JSON parse cannot carry, so raw fetch is the only route; `TestcaseDetailTable` reads a JSON API route and relies on its own error shape rather than the `{success, error}` contract. Both are recorded as classifications, not as debt, and a guard pins the list at two so a third direct call has to be argued for rather than discovered.
### The API layer is guarded one level deeper than it looks (2026-12-03)

Every API route was audited against the project's second law. A first pass grepped each `route.ts` for a permission or session check and reported **19 of 52 unguarded** — which was wrong, and wrong in the worst direction. The guards live where the work does: the stream routes declare `permissions: [...]` inside `createLiveStreamRoute`, and the list routes delegate to `lib/services/*`, which call `ensurePermission`.

Following each route's own imports one level gives the true number: **52 routes, 0 unguarded.** The lesson is now the plainest in the file: an audit that reads only the first file it lands on will report absence where the thing lives one import away. Nothing in the panel was changed for this.
### The board in dark mode, topic by topic (2026-12-03)

All six topics were opened in dark and read: the pressed topic and mode take the dark accent with dark ink, the question and its answer format stay legible, and each candidate's own surface renders in its dark palette — the key sheet's chords, the empty row's two typographies, the hover bands, the withheld table and the stale stub, and the three height frames. Two slides of this sweep are worth naming: the dialog is drawn on the page ground in both modes, so it reads by its overlay and its shadow rather than by a fill difference, and that is how the panel's own dialogs read too.
### Every dialog has a name (2026-12-03)

Measured: **48 `<Dialog>` uses in feature code, all 48 pass a `title`**, so each has an accessible name. Pinned by a guard so a fifty-ninth cannot arrive nameless. The measurement is a clean result rather than a defect, and it is recorded because a clean result that was never checked looks exactly like one that was.
### Every icon-only control is nameable (2026-12-03)

Measured: **36 icon-only `Button` uses across the panel, all 36 with an `aria-label` or a `tooltip`**, so none is unnameable to a screen reader. Pinned by a guard. This is the second clean measurement in a row, which is the point worth recording: the guard line has stopped finding defects, so the next rounds will be verification only rather than more guards.
### The feedback gate was a false zero, found by an independent audit (2026-12-03)

The gate asked for an `InlineAlert` with `tone="success"` — the literal, double-quoted form — and printed a
clean OK while **four components passed a ternary**: `tone={applied ? 'success' : 'destructive'}`,
`tone={report.failed > 0 ? 'warning' : 'success'}`, and two more. Its exact regex over `src` matched nothing;
a scan for a success tone found four files, all of them reporting an action's outcome inside the surface, which
is the shape topic 21 replaced with the corner snackbar.

The detector now also matches a brace expression carrying `'success'`, and the gate **fails on those four**, which
is the proof that the new pattern reads the code. The baseline records them as counted debt (**4**), the same way
the status-colour and raw-control ratchets work: the gate may only fall, and it now sees what it could not before.

**The audit that caught it was run by a subagent, not by me**, with a brief to catch a false claim and to name any
check whose output would look identical with its rule broken. It confirmed seven claims with its own commands and
returned three disagreements: this one, the eslint cap below, and a stale scaffold sentence. Four of the four
bands it checked on my ledger were right; the one that was wrong was the one **I** had never re-measured after
widening anything.
### The chain now proves its own manifest (2026-12-03)

`design:constraints` is a hand-written `&&` list, so a gate dropped from the list — or a gate file no alias runs —
leaves the chain green with one fewer rule, and **nothing in the output says so**. The independent audit named this
as the sharpest way the chain could lie: a passing line count is not evidence that every gate ran.

`design:chain` closes it by measuring the list itself: every chained name must resolve to an alias, **every gate
alias must be in the chain**, every alias must point at a file that exists, and every `__check_*.mjs` on disk must
be reachable from an alias. Falsified the moment it was written: removing `design:pair` from the chain made it fail
with `design:pair exists but the chain does not run it`, and restoring the chain made it pass.

The chain is now **54 gates** and reports **64 `OK -` verdicts**. A gate can no longer disappear quietly, which means
the count in the record is now a fact about the chain rather than a habit of counting lines.
### The selection checkbox is one definition again (2026-12-03)

Four components retyped the shared checkbox class: the appearance field control, the backup selection section, the
schedule form, the contest bulk-edit dialog and the multi-select primitive, each writing `size-4 accent-primary` with
its own tail. The guard that claimed the checkbox had one definition matched only the **full** literal, so every
partial copy was invisible to it — the same narrow-detector failure the second audit found in seventeen gates.

All five now take `SELECTION_CHECKBOX_CLASS` and append only their own extras, and the guard matches the **class
itself** wherever it is retyped: it asserts one owner and **zero hand-written copies**. The test passes on the
widened form, which is the proof the copies are gone rather than merely renamed.

`ContainerRow`'s custom switch-like checkbox is **not** converted: the shared class is a native input's accent, and
this control is a filled button with its own geometry, so turning one into the other is a visual choice rather than
an application. It stays recorded as the one centralisation finding that needs the owner's word.
### A newly measured ratchet: the retyped caption (2026-12-03)

The class that states a small bold uppercase caption with muted ink exists once, as `LABEL_CLASSES`, and it was
retyped **83 times across 56 files** with its own tracking and margins (the largest single variant eleven times in the
task editors). Every copy is legible, so no contrast or token gate could see the drift: it is the design system
degrading one letter-space at a time.

`design:label-class` counts them as a ratchet that may only fall. Falsified by adding one more retyped caption, which
raises the count and fails. The chain is now **54 gates**.
### Six retyped field surfaces now use the shared one (2026-12-03)

Six files defined their own `FIELD_CLASSES` from a copy of the field surface, and every copy was **behind the
decided one**: it carried the border, the padding and the focus ring but **not `disabled:cursor-not-allowed
disabled:opacity-45` and not `aria-invalid:`** — which is the same defect the settings page had, where a field the
reader cannot edit looks editable. They now call `fieldClasses(false)`, so the decided states reach them from one
source.

The remaining retyped surfaces are inline `className` strings in five files (two h-11 variants, one `font-mono`
textarea, one countdown menu, one ranking combobox); they are the next batch, and a ratchet will count them so a
seventh copy cannot arrive unnoticed.
### The field surface as a ratchet (2026-12-03)

`design:field-copy` counts a retyped field surface outside `fieldClasses()`: **16 remain in 16 files**. Each is the
same defect the six migrated copies had — a surface missing the decided disabled and invalid states — and the count
may only fall. Falsified by adding one more copy, which raises the count and fails. The chain is now **54 gates**.
### Five more field copies migrated, the ratchet lowered to 12 (2026-12-03)

The five files that stated the field surface as a local constant now take `fieldClasses(false)`, keeping only the
extras they genuinely need (`flex h-11` on the select surfaces). Their copies were behind the decided surface in the
same two ways as the first batch — no disabled state and no `aria-invalid` — so a field the reader cannot edit
looked editable in each of them.

The ratchet fell **16 → 12**, and the twelve that remain are inline `className` strings in nine files, including
two `h-11` selects, a `font-mono` textarea and the ranking combobox; they are the next batch.
### The primitives take the shared field surface, ratchet 12 → 8 (2026-12-03)

Four primitive surfaces now take `fieldClasses(false)` with only their own geometry kept (`flex h-11`): the language
picker's input, the multi-select's search field, and the two security panels' native selects. Their copies carried
the ring and the disabled state but **not `aria-invalid:`**, so a rejected value looked like an accepted one.

The ratchet fell **12 → 8**: the eight remaining are feature-level inline strings (two `h-11` selects, three bulk-edit
fields, a countdown menu, a combobox, a bulk-add modal) and are the next batch.
### The field-surface ratchet is at ZERO (2026-12-03)

Every retyped field surface is gone: **0 in 0 files**. The last eight — two `h-11` selects, the three bulk-edit fields,
the countdown menu, the ranking combobox and the bulk-add modal — now take `fieldClasses(false)` with only their
own geometry kept. Each had been written before the decided disabled and `aria-invalid` states existed, so in each
of them a locked field looked editable and a rejected value looked accepted.

The ratchet's descent: **16 → 12 → 8 → 0**, with the gate printed in every verdict along the way. It stays in the
chain at zero, because zero is the state a new copy has to fail against.
### The caption copies that already agreed with the shared spacing are migrated (2026-12-03)

Seven caption literals in six files already carried `tracking-widest` — the shared class's own value — and differed
only by a margin or a `block` display, so they are now `cn(LABEL_CLASSES, '…')` with no visual change at all. The
ratchet fell **83 → 76 across 50 files**.

The remaining spread is the decision this cannot touch: **49 carry no tracking, 21 `tracking-wider`, 6 `tracking-widest`
with an extra size token**. Row 33 asks which one the panel keeps, and until it is answered those copies stay
counted rather than silently rewritten.
### A general form of the copy defect, measured (2026-12-03)

The field surface and the caption each had one home and dozens of retyped copies, and each was found only by
inspection. The general form is measurable: a **class literal of four or more utilities appearing verbatim in two or
more files** is a copy. `design:copy-literal` counts them — **87 remain** — and may only fall. Falsified by adding a
duplicate literal, which fails. The chain is now **54 gates**.

That number also explains why the rest of the caption and panel duplication is not migrated: 87 copies include
families whose difference **is** a decision (the caption's spacing, row 33; the panel padding, which the card's own
`p-6` policy sets), and rewriting them would take the decision by default.
### Panel frames folded into constants, and a second label style found (2026-12-03)

Eleven identical panel-frame literals in six files — the plain `rounded-none border border-border p-3` and its muted
twin — are now `PANEL_FRAME` and `MUTED_PANEL` from one module. The strings are unchanged, so **no pixel moved**; the
copy-literal ratchet fell **87 → 85**.

The same pass found something a constant cannot fix: **two label styles rule the forms.** The shared caption
(uppercase, bold, muted) governs `FormField` and `LimitField`, and a sentence-case medium label is retyped nine times
— the two are different rules, not variants. That is a visual choice, so it is **row 34**, drawn as topic 34 with the
shared field's label in the same frame as the reference.
### The list frame is one constant too (2026-12-03)

Five `<ul>` wrappers across four backup files wrote `divide-y divide-border rounded-none border border-border` by hand;
they now take `LIST_FRAME` from the surfaces module, unchanged in the DOM, and the copy-literal ratchet fell **85 → 84**.

Two attempts at a scripted fold corrupted a file each and were reverted before anything was committed — the second
one because the import insertion point was computed as the last line starting with `import`, which sits in the middle
of a multi-line import. The fix was to recognise the closing `} from '…';` line instead; the lesson is the same as
the audit's: a detector that reads the start of a construct will place its edit in the middle of it.
### The sentence-case label is folded, not decided (2026-12-03)

The nine sentence-case labels (`text-sm font-medium text-foreground ml-1`) now take `SENTENCE_LABEL` from the field
styles module. **No pixel moved** — the string is identical — but the style row 34 is about now has **one place to
change** instead of nine, which is what makes a later answer cheap to apply. The copy-literal ratchet fell **84 → 83**.

The fold is deliberately not a decision: whether a form's label is an uppercase caption or a sentence case stays
open as row 34, drawn as topic 34.
### The ledger: numbers in prose now have a gate under them (2026-12-03)

The record's prose drifted three times — the status ratchet re-based from 178 to 158, the control heights changed when
their rule widened, and older figures stood beside newer ones until an audit read them. A number in prose has no
gate under it unless one is written, so there is now one:

`DESIGN-SCAFFOLD.md` carries a **ratchet ledger** between `<!-- ratchet-ledger:begin -->` markers — one row per
ratchet gate with its count — and `design:record-numbers` compares **every row against that gate's own baseline file**.
Falsified by editing a ledger number: the gate fails naming the row and both numbers. The chain is now **54 gates**.

It also caught two real things while being wired: the ledger's control-height row was one re-baseline stale, and the
height gate had **stopped seeing the files its own migration created** — a control that takes `fieldClasses()` no
longer carries the `border-input` literal, so the detector recognised only the pre-migration spelling. Fixed by
matching `fieldClasses(` as well, which restored **11 controls at 44px**.
