# DESIGN.md — the decisions this panel is built on

**Status:** the only design authority in `admin-panel/`. Read it before touching a page.

**What this file is.** A record of decisions the owner made. Nothing else. A rule in here is
binding because he chose it, on a date, from a rendered comparison, and the value he chose is
written down. This file does not argue, justify or explain; those live in the render and the
research note.

**What this file is not.** A place for an agent's judgement. An agent proposing a rule, however
well argued, is not a decision and never becomes one by sitting here. Proposals live in
`DESIGN-NO-WEIGHT-agent-rules.md` until the owner accepts one.

**The rule that governs every agent working on this panel.** Code is not evidence. A component
that already does something is not a reason to decide it; it is a reason to ask whether it
followed a decision, and to mark it as undocumented if it did not. The existing frontend carries
no authority whatsoever, and neither does any design an agent authored earlier.

---

## 1. Decided

Only the owner's choices. Empty until he makes one.

| # | Topic | Decision | Value | Decided | Settled by |
|---|---|---|---|---|---|
| 1 | Surfaces | Warm-grey sand ground, ink at near-black in light and near-white in dark. A card does **not** separate by tone in light mode, so its boundary is an edge. | light ground `#ecebe6`, ink `#111111` (15.82:1), muted ink `#5a5a5a` (5.78:1); dark ground `#1a1917`, ink `#f5f5f5` (16.11:1), muted ink `#a0a0a0` (6.72:1) | 2026-11-27 | `t1-self.html`, measured in-render; card separation 1.19:1 light / 1.33:1 dark at a 40% lift, so no light palette reaches a visible tone separation and the edge carries it |
| 2 | Accent | Maroon carries the primary action, links and the focus ring. | light `#7a2439`, link 8.22:1, button label 9.82:1; dark `#f8acb7`, link 9.68:1, button label 10.41:1 | 2026-11-27 | `t2-accent.html`, measured on the topic-1 ground; Carbon blue 4.19:1 and GitHub blue 4.35:1 dropped as link text before rendering |
| 3 | Status colours | Cool slate in light, the maroon family in dark. A status reads as an outline chip by default, with a dot beside it in a row and a filled block only where it must shout. | light `#2c6350` / `#7d5a1e` / `#8f2a33` / `#2d4f6e` (5.9 / 5.3 / 6.9 / 7.2); dark `#a8d8bd` / `#e8c47a` / `#f2a8a2` / `#a8c8e8` (11.06 / 10.55 / 9.12 / 10.12) | 2026-11-27 | `t3-light.html` and `t3-status.html`, both on the topic-1 ground; the first published sets failed light mode (Carbon 4.2, Primer 4.1 to 4.5 at best) and every set was re-swept for depth on sand |
| 3b | Accent vs failed | The accent and a failure are 25deg apart in hue so an action never looks like an error. Failed resolves to `#a83218`; the accent stays exactly the maroon of topic 2. | accent `#7a2439` 345deg, failed `#a83218` 11deg, gap 25deg; failed chip derived from its own ink | 2026-11-27 | `t3-collision.html` after the token gate refused a 10deg gap, plus the gate itself now passing |
| 4 | Type scale | Major third, 16px base x 1.250. A step serves one job, and nothing sits between steps. | label 10.2 / meta 12.8 / body 16 / lead 20 / section 25 / page 39.1 px | 2026-11-27, re-affirmed 2026-11-29 | `t4-type.html`, every step rendered as a real page top before the choice; re-affirmed after the owner saw the 10.2px label used beside a 32px number and kept the row rather than raise it |
| 5 | Shape | Every corner square: card, control, field and chip. Nothing on a page is rounded, so shape carries no meaning and the edge is the only separator. | card 0, control 0, field 0, chip 0 | 2026-11-27 | `t5-shape.html`, every radius shown on a card holding a chip, a button and a field |
| 6 | Elevation | Hard offset: a 1px border plus a 4px solid offset shadow. The offset colour is per mode, because an ink offset on dark inverts into a second bright edge. | light border `#111111` + offset `#111111` 4px; dark border at 30% white + offset `#8a8a88` 4px (4.60:1 against the ground) | 2026-11-27 | `t6-elevation.html` for the vocabulary, `t6b-offset.html` for the dark weight sweep |
| 7 | Density | Dense: a 32px row, a 32px control, and an 8px gap between rows. One density only, no second mode. A row that carries its name with the id beneath it is 40px, because two lines do not fit 32px; the 32px row is for rows without a two-line identity. | identity row 40px, row 32px, control 32px, gap 8px | 2026-11-27, identity row amended 2026-11-29 | `t7-density.html`, shown as the contests table where density is felt; the identity row was amended from `comparison.html` topic 17 option I1, chosen over inline id and a reference column (2026-11-29) |
| 8 | State and focus | Invert: hover flips the fill to the ground with accent ink, press flips it to ink, focus is a 3px accent ring outside the shape, selected is a 2px accent outline, disabled is 45% opacity. | hover: fill = ground, ink = accent; press: fill = ink; focus: 3px accent ring at 2px offset; selected: 2px accent outline; disabled: opacity .45 | 2026-11-27 | `t8-state.html`, all six states on a real control in both modes |
| 9 | Motion | Carbon productive: 240ms on the IBM curve, the same duration for every moment. | 240ms, `cubic-bezier(.2,0,.38,.9)` | 2026-11-27 | `t9-motion-live.html`, a live playground where each duration could be felt rather than read |
| 10 | Dark mode | Three states: Light, Dark and System. System is the default, and an explicit choice is remembered per operator and outranks the system after it is made. | control with light / dark / system; stored per operator; system default | 2026-11-27 | `t10-darkmode.html`, a live toggle showing both modes from all nine prior decisions |
| 11 | Logo | The current hexagon/lightbulb/S silhouette stays, with no badge fill: the accent draws the hexagon and glyph on the transparent page. Maroon in light, pink in dark. | light stroke `#7a2439` on transparent, 8.22:1 against ground; dark stroke `#f8acb7` on transparent, 9.68:1 | 2026-11-27 | `t11-current-redesign.html` R2 outline, shown at sidebar, favicon and login size in both modes |
| 12a | Navigation, desktop | Group bars, 190px wide. Every group is a non-routable secondary-filled bar with a square marker and route count; every page is an indented link with a › and the selected page carries a 2px accent outline. | sidebar 190px, group bar 1px border + secondary fill, page indent 17px, selected outline 2px at -2px offset | 2026-11-27 | `t12a-nav-v2.html`, live light/dark comparison of four hierarchies; replaces the earlier rule-only sidebar, which made a group look like a page |
| 12b | Navigation, narrow | Full-screen menu: the menu replaces the page, giving all 24 routes the full width. A menu button and an x control are the only chrome while it is open. | full-screen replacement, menu button top-left, x top-left to close | 2026-11-27 | `t12b-nav-narrow.html`, closed and open in both modes at phone width |
| 13 | Page frame | Full width with 16px padding. The top is a split header: breadcrumb and one title on the left; the primary action on the right, vertically separated. No subtitle or explanatory description. Read metadata may sit on the right when it helps judge freshness. The first content block starts 20px below the header. | content full width, padding 16, split header, one title, no subtitle, first block gap 20px | 2026-11-27 | owner correction on `t14-layouts.html`: a title plus an explanation spends attention without adding state |
| 14a | Per-page scope | Decide by archetype first: dashboard, list, detail, settings, board and redirect. Then review each page against its archetype and decide exceptions one page at a time. | six archetypes, then per-page exception review | 2026-11-27 | route registry: dashboard 1, list 32, detail 25, settings 7, board 5, redirect 6 |
| 14b-1 | Dashboard layers and pruning | The dashboard is four content layers: Service, Attention, Facts and Activity. Each layer is hidden independently when the person lacks its permission or it has no accessible content. Actions and individual stats are pruned independently inside a visible layer. Layer numbers are discussion aids, never UI. | four layers, per-layer permission gate, per-action and per-stat gate, no empty or denied cards | 2026-11-27 | `t14-dashboard.html`, live permission toggles showing layers disappear rather than render empty |
| 14b-2 | Dashboard layer order | Service, Attention, Facts, Activity. | service first, then work needing attention, then totals, then recent change | 2026-11-27 | `t14-dashboard.html`, order decided separately from the layer/prune model |
| 14b-3 | Dashboard model | Chart first: one verdict line, then the activity chart as the page, then a compact key strip, then attention rows. The chart answers "is the work moving"; totals are reference, so they shrink below it. This supersedes the 14b-2 ordering, which the same render showed putting reference totals above the shape of the work. | verdict line, activity chart full width, key strip of four, attention rows last | 2026-11-27 | `t14-dash4.html`, chosen over the verdict-and-keys and component-board models |
| 14b-4 | Container page model | The per-service board belongs to the containers page, not the dashboard. Current state only: one row per service with a state word and its controls, plus the measured CMS running/total. History bars and uptime percentages are NOT AVAILABLE because `monitor_targets` has no result column; the earlier hard-coded 99.9% card was fabricated and is removed. | one row per service, state word, measured CMS running/total, no history or uptime | 2026-11-27 | `prisma/schema.prisma` `monitor_targets` has no result column; `containers-pending-stats.test.tsx` proves the count excludes external containers |
| 14b-5a | Dashboard summary set | Row 14b-5's ten summaries stand as recorded, in that order: services, judge queue, answers sent, answers to check, next deadline, people taking part, questions waiting, last backup, admin actions, tasks. The eight the page happened to render (tasks, people, last backup, admin accounts, groups, monitor targets, banned addresses, participants) are dropped, including the ones that duplicated the attention rail. | ten summaries in the recorded order, each pruned by its own read's permission; nine are rendered today and "services" waits for a read that does not audit itself | 2026-11-30 | `comparison.html` topic 14b-5a, option A chosen over B (the eight on screen); the file renders both strips over the same rail |
| 14b-5 | Dashboard layout | L1 workbench on wide screens: the activity chart takes the upper-left, the attention rail sits beside it, and the system/scale strip spans below. On narrow screens the same blocks reflow to L2 narrative order: chart, attention, system. One title, no subtitle. Ten summaries: services, judge queue, answers sent, answers to check, next deadline, people taking part, questions waiting, last backup, admin actions, tasks. Each opens its detail and then the full page; every block is pruned by permission. | 1.65fr / 1fr workbench, full-width system strip, single-column narrow reflow, ten permission-aware summaries | 2026-11-27 | `t14-layouts.html` L1 chosen; L3 dropped for duplicating three signals and squeezing the system table into a narrow rail |
| 14b-6 | Dashboard gap and spacing | The workbench's left column fills the rail's height with two equal trends, so no void is left under the chart. The first block starts 20px below the header; a chart carries 6px between its title and its number and 8px between the number and its plot. A rail shorter than its column ends at its own content: the column stretches, the rail does not. | two equal trend rows, first block 20px, title to number 6px, number to plot 8px, rail top-aligned | 2026-11-27 | `t14-f2-fixed.html`, void removed and the 20px header gap verified in both modes |
| 14b-7 | Dashboard attention rail | Group by domain in the fixed order Contest, Security, Administration. Every permitted item appears exactly once in its own section; a domain with no permitted item is omitted. No tabs, no urgency reordering, no duplicate urgent band. | grouped rail, Contest then Security then Administration, empty groups omitted | 2026-11-28 | `t14-rail-principles.html` candidate A chosen after the question was re-asked; all three candidates held the same seven items in light and dark |
| 14c-1 | List layers | Five layers: Header, Query, Selection, Rows, Pagination. Selection appears only when rows are selected and bulk action is permitted. | header / query / selection / rows / pagination | 2026-11-27 | `t14-list.html`, live permission and selection pruning |
| 18 | Dialog | The width follows the job: a confirmation opens compact, an editor opens wide with two columns, and the footer states the consequence on the left with the actions on the right. One dialog still: it dims the page, traps focus, and closes on escape, the overlay, or the explicit control. | confirm 448px / editor 672px (both at the sm breakpoint, where the dialog becomes a centred box); two-column field grid in the wide form; footer = consequence left, actions right; dismissal: escape, overlay press, close control, all reported as the reason | 2026-11-30 | `comparison.html` topic 18, D2 chosen over D1 (one compact width for every dialog) and D3 (medium width, primary action stacked under the fields) |
| 17 | Table anatomy | The name is the row's identity with the id beneath it as reference, never an id column first. Related sizes sit adjacent and right aligned so they compare down the column. State is one chip; a date range states dates only. Every list table carries a caption naming what it holds. | name+id cell, right-aligned sizes, one state chip, caption | 2026-11-27 | `t17-list.html` model 2 chosen; NN/g first-column and adjacency rules, GOV.UK caption requirement |
| 16b | A block's own secondary actions | The block's own secondary action sits in an action row directly above the block's card, aligned to the card's right edge and outside the container; the card stays content only and its bar stays the block's name only. The rule is normalized: it applies to every block that carries a secondary action, and a block that needs a different placement is proposed again and recorded as a marked exception. | action row above the card, right aligned, outside it; one norm for every block; exceptions proposed and marked | 2026-11-29 | `comparison.html` topic 16b, F2 chosen over F1 (footer row inside the card) and F3 (toolbar as the first body row); the first render named two variants that do not exist so the buttons fell back to the default, which read as low contrast and was my artefact's bug, not the panel's; rebuilt with `secondary` and `positiveOutline` |
| 16a | Totals | An urgency-sorted table, not tiles and not bars: what the count is, its value or one state chip, a trend drawn where the panel stores history for it, and a way into the detail. No reference or pre-analysis column, because the interface states what it read and leaves the judgement to the reader. The table uses its width for those columns rather than leaving white space around a plain text list. | urgency-ordered rows at 32px; columns count, now (number or one chip), trend (sparkline only where a series exists), open; no reference column; the page keeps its chart where the data has one | 2026-11-29 | `comparison.html` topic 16a fourth pass, option C chosen over A (action line then table) and B (grouped cards); chosen with two corrections: the reference column removed as pre-analysis, and a trend/resource visual added where history exists |
| 16 | Layout and placement | The page owns the query and the identity: filters and count ride a band above the block, identity facts ride a band under the tabs, the save is the page action, and a card holds content only with its own bar carrying just the block name. The pager sits below the block at page level. | page band above block, facts band under tabs, save in page header, block card = title bar + content, pager below block right-aligned; measured: first row 159.58px, count 96x16 at x1375, facts 1466x53, save 121x32 in the header, row 32px | 2026-11-29 | `comparison.html` topic16 option B, light and dark toggled in place; chosen over A Block bar (142.58px of chrome) and C Workbench (102px); 27 measurements read through with 0 errors |
| 15 | Card | A card is the container for one named block: 1px ink edge plus the 4px hard offset, square, filled with the ground, with a header bar separated from the body by a 1px rule that carries the block's title. A surface holds at most three. Where a block's own actions, filters and counts sit is **not** decided by this row. | edge 1px `var(--border)`; offset `4px 4px 0 var(--offset)`; radius 0; fill `var(--card)`; header rule 1px; max 3 per surface | 2026-11-29 | `t15-cards.html` candidate B, chosen over A (rule only), C (edge only) and D (label rail); the same answer left every interior control position to topic 16 |

Each row states: what was decided, the exact values, the date, and the render or measurement
that settled it. A row here needs no other justification and may not be re-argued by a later
agent; only the owner can change it.

## 2. Open — the queue

The order is dependency order, not preference: topics 1–10 decide what every other topic is
allowed to use. A topic moves out of this table only when a row appears in §1.

| # | Topic | What he decides |
|---|---|---|

| 19 | Tooltip | what earns a tooltip, how much it says, and how it is reached by keyboard |
| 20 | Overflow and menus | which actions stay visible and which hide behind a menu or a row action |
| 21 | Feedback | what happens after an action: nothing, a message, a snackbar, an undo |
| 22 | Bulk actions | how a selection is made, shown, previewed and undone |
| 23 | Seven states | empty, loading, error, denied, stale, dense, narrow: what each one looks like |

## 3. How a topic is decided

0. **Chat carries only what the decision needs.** Context, the rendered preview and the question.
   No process narration, no "what I am doing now". A retry of a question starts again with the full
   context and the preview embedded; it never points back to an earlier message.
1. **The field is swept, not sampled.** Every real candidate is generated from primary sources,
   and one that fails a hard requirement is dropped with one line saying why.
2. **Every candidate is rendered, and switched in place.** Light and dark, on the panel's own
   fragment, with the measurement under each option. Never prose, never a swatch list. The
   comparison is one HTML file whose buttons toggle the options and the mode in place, so each
   treatment is seen where it will stand instead of below the others, and the file is overwritten
   for the next comparison (owner, 2026-11-29).
3. **One question, one topic.** The answer to one topic changes which candidates survive in the
   next, so topics are never bundled into one form.
4. **The chosen values are recorded exactly.** If he picks a pair, that pair is the decision; an
   agent's later worry never outranks a selected artefact.
5. **Code follows the decision, never the reverse.** Nothing is applied to a page until its topic
   is in §1, and the application is its own step with its own gate.

## 4. Applying a decision

A decided topic reaches the code as a step of its own: the tokens carrying the values, a gate
that measures them and is proved to fail when one is wrong, then the surfaces rebuilt on them.
A page is never edited to match a topic that has not been decided.
