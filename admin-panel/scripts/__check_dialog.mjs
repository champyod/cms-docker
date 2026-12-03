#!/usr/bin/env bun
/**
 * The dialog gate: topics 18 and 24 as measurements.
 *
 * WHY this exists: every dialog in the panel set its own width through a className, so the same
 * "dialog" opened 448px on one page and 1152px on another. The owner decided (2026-11-30) that the width
 * follows the job — a confirmation compact, an editor wide, with the footer stating the consequence on the
 * left and the actions on the right — and (2026-12-02) that a dialog whose job is reading a wide data grid
 * gets a third width of its own rather than being forced into the editor's.
 *
 * Usage: bun scripts/__check_dialog.mjs [--update]
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const dialog = read('src/components/core/Dialog.tsx');
if (!/export type DialogWidth = 'confirm' \| 'editor' \| 'worktable'/.test(dialog)) problems.push('DialogWidth is not the decided set of three');
for (const [job, width] of [['confirm', 'sm:max-w-md'], ['editor', 'sm:max-w-2xl'], ['worktable', 'sm:max-w-5xl']]) {
  if (!new RegExp(job + ": '" + width + "'").test(dialog)) problems.push('the ' + job + ' width is not ' + width);
}
if (!/export function DialogFooterBar/.test(dialog)) problems.push('DialogFooterBar is gone');

/**
 * Surfaces allowed to reach past the shared Dialog, each with its reason.
 *
 * WHY the list exists: the shared Dialog owns a header, a padding and a footer, and a surface that owns
 * none of those — the command palette is a searching surface with its own scroll container — would have to
 * override all three to use it. A second bypass must be argued for here rather than added quietly.
 */
const BYPASS = {
  'src/components/palette/CommandPalette.tsx': 'a palette, not a dialog: no header, no padding, its own scroll container',
};

const bypassing = [];
for (const file of readdirSync(join(ROOT, 'src/components/palette'))) {
  const rel = 'src/components/palette/' + file;
  if (read(rel).includes('<DialogContent')) bypassing.push(rel);
}
for (const file of walk(join(ROOT, 'src'))) {
  const rel = file.replace(ROOT + '/', '');
  if (rel === 'src/components/core/Dialog.tsx' || rel === 'src/components/ui/dialog.tsx' || rel === 'src/components/ui/command.tsx') continue;
  if (rel.startsWith('src/components/palette/')) continue;
  if (read(rel).includes('<DialogContent') || read(rel).includes('<DialogRoot')) bypassing.push(rel);
}
for (const rel of bypassing) {
  if (BYPASS[rel] === undefined) problems.push(rel + ' reaches past the shared Dialog without a reason recorded here');
}

const group = read('src/components/groups/GroupFormDialog.tsx');
if (!/width="editor"/.test(group)) problems.push('the group editor is not the editor width');
if (!/<DialogFooterBar/.test(group)) problems.push('the group editor footer is not the decided footer');

const dict = JSON.parse(read('src/en.json'.replace('src/en.json', 'src/dictionaries/en.json')));
if (!dict.groups.saveConsequence) problems.push('the group editor has no consequence line');

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/[.]tsx$/.test(full)) out.push(full);
  }
  return out;
}

/**
 * True when a <Dialog> or <DialogContent> element sets its own max-width.
 *
 * Scoped to the element, not the file: a preview pane inside a dialog may legitimately carry a
 * max-width of its own, and a file-wide match cannot tell that apart from the dialog sizing itself —
 * which is how three dialogs sat in this baseline after they had already moved.
 */
function dialogElementSizesItself(source) {
  const pattern = /<(?:Dialog|DialogContent)[\s/>]/g;
  let match = pattern.exec(source);
  while (match !== null) {
    // A JSX tag ends at the first '>' that is outside a string and outside a brace: an arrow function
    // inside an attribute contains a '>' of its own, and a naive indexOf truncates the tag before the
    // className it is looking for — which made this detector miss nine self-sizing dialogs at once.
    let end = -1;
    let quote = '';
    let depth = 0;
    for (let i = match.index; i < source.length; i += 1) {
      const char = source[i];
      if (quote !== '') { if (char === quote) quote = ''; continue; }
      if (char === '"' || char === "'") { quote = char; continue; }
      if (char === '{') depth += 1;
      else if (char === '}') depth -= 1;
      else if (char === '>' && depth === 0) { end = i; break; }
    }
    if (end !== -1) {
      const tag = source.slice(match.index, end + 1);
      // Any max-w- on the opening tag means the dialog states its own width: single quotes and backticks are
      // the same rule in a different spelling, and an independent audit showed single quotes passing the first
      // version untouched (2026-12-03). A width token is returned so a baselined dialog cannot change its width
      // quietly either.
      const width = /max-w-[a-z0-9\[\]-]+/.exec(tag)?.[0];
      if (width !== undefined) return width;
    }
    match = pattern.exec(source);
  }
  return null;
}
const inline = [];
for (const file of walk(join(ROOT, 'src'))) {
  const rel = file.replace(ROOT + '/', '');
  if (rel === 'src/components/core/Dialog.tsx' || rel === 'src/components/ui/dialog.tsx') continue;
  const source = read(rel);
  if (!/<Dialog[\s/>]/.test(source) && !/<DialogContent[\s/>]/.test(source)) continue;
  const width = dialogElementSizesItself(source);
  if (width !== null) inline.push({ file: rel, width });
}

const BASELINE = resolve(ROOT, 'scripts', 'dialog-width-baseline.json');
// The baseline records a file AND the width it stated, so a baselined dialog that changes its width is a
// rise rather than silence. WHY: an independent audit widened a baselined dialog's max-w and the first version
// of this ratchet could not see it (2026-12-03).
if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, JSON.stringify({ dialogs: [...inline].sort((a, b) => a.file.localeCompare(b.file)) }, null, 2) + '\n');
  console.log('dialog: baseline written with ' + inline.length + ' dialog(s) still sizing themselves');
  process.exit(0);
}

const raw = JSON.parse(readFileSync(BASELINE, 'utf8'));
const baseline = raw.dialogs.map((entry) => (typeof entry === 'string' ? { file: entry, width: '' } : entry));
const risen = inline.filter((entry) => {
  const known = baseline.find((base) => base.file === entry.file);
  return known === undefined || (known.width !== '' && known.width !== entry.width);
});
const fell = baseline.filter((entry) => !inline.some((current) => current.file === entry.file));
if (risen.length > 0) {
  console.error('dialog: ' + risen.length + ' dialog(s) set their own width or changed it: ' + risen.map((entry) => entry.file + ' (' + entry.width + ')').join(', '));
  console.error('Use width="confirm", width="editor" or width="worktable" on the shared Dialog.');
  process.exit(1);
}
if (fell.length > 0) {
  console.error('dialog: ' + fell.length + ' dialog(s) left the baseline; lower it: ' + fell.map((entry) => entry.file).join(', '));
  process.exit(1);
}
if (problems.length) {
  console.error('dialog: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md sections 1 rows 18 and 24 are the source.');
  process.exit(1);
}
console.log('dialog: OK - three widths by job (448 / 672 / 1024), one footer bar, and ' + inline.length + ' dialog(s) still sizing themselves (a ratchet that may only fall)');