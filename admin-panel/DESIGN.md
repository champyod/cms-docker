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
| | | *nothing decided yet* | | | |

Each row states: what was decided, the exact values, the date, and the render or measurement
that settled it. A row here needs no other justification and may not be re-argued by a later
agent; only the owner can change it.

## 2. Open — the queue

The order is dependency order, not preference: topics 1–10 decide what every other topic is
allowed to use. A topic moves out of this table only when a row appears in §1.

| # | Topic | What he decides |
|---|---|---|
| 1 | Surfaces | the two ground tones for light and dark, and whether a layer is a tone, a border or a shadow |
| 2 | Accent | the colour of the one primary action, links and focus, as a light and a dark value |
| 3 | Status colours | success, warning, error, info, unknown: which hue, and which second channel carries the meaning |
| 4 | Type scale | the steps, the ratio and base, and which step each job takes |
| 5 | Shape | corner radius per object kind, and whether a nested surface steps in from its parent |
| 6 | Elevation | how a raised thing separates from what it sits on |
| 7 | Density | row height, control height, gap rhythm, and whether a second mode exists |
| 8 | State and focus | what hover, pressed, selected, focus and disabled each do |
| 9 | Motion | durations and easing per job, and whether animation exists at all |
| 10 | Dark mode | whether it is a choice, a system follow, or both |
| 11 | Logo | the colours, the form, and how it survives on both surfaces |
| 12 | Navigation | where sections live, how deep, what the header carries, and what appears at narrow widths |
| 13 | Page frame | content width, the top of a page, the page title, and the space above the first block |
| 14 | What each page carries | page by page: which facts belong on it, in what order, and which are links instead |
| 15 | Card design | whether cards exist, what one contains, its title, its edge, and how many a page may hold |
| 16 | Layout and placement | how a page distributes its blocks, and where the decision sits |
| 17 | Lists and tables | row anatomy, columns, sort and filter placement, pagination, and what a row shows at a glance |
| 18 | Dialog | how a dialog opens, its width, its title, its actions, and what closes it |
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
2. **Every candidate is rendered.** Light and dark, on the panel's own fragment, with the
   measurement under each option. Never prose, never a swatch list.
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
