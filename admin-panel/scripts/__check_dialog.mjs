#!/usr/bin/env bun
/**
 * The dialog gate: topic 18 as a measurement.
 *
 * WHY this exists: every dialog in the panel set its own width through a className, so the same
 * "dialog" opened 448px on one page and 896px on another. The owner decided (2026-11-30) the width
 * follows the job: a confirmation compact, an editor wide with two columns, and the footer states the
 * consequence on the left with the actions on the right.
 *
 * Usage: bun scripts/__check_dialog.mjs
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const dialog = read('src/components/core/Dialog.tsx');
// Topic 24 (2026-12-02, W2): a third width for a dialog whose job is reading a wide data grid.
if (!/export type DialogWidth = 'confirm' \| 'editor' \| 'worktable'/.test(dialog)) problems.push('DialogWidth is not the decided set of three');
if (!/confirm: 'sm:max-w-md'/.test(dialog)) problems.push('the confirm width is not 448px at the sm breakpoint');
if (!/editor: 'sm:max-w-2xl'/.test(dialog)) problems.push('the editor width is not 672px at the sm breakpoint');
if (!/export function DialogFooterBar/.test(dialog)) problems.push('DialogFooterBar is gone');
if (!/worktable: 'sm:max-w-5xl'/.test(dialog)) problems.push('the worktable width is not 1024px at the sm breakpoint');
if (!/confirm: 'sm:max-w-md'/.test(dialog) || !/editor: 'sm:max-w-2xl'/.test(dialog)) problems.push('a decided width moved');

const group = read('src/components/groups/GroupFormDialog.tsx');
if (!/width="editor"/.test(group)) problems.push('the group editor is not the wide dialog');
if (!/<DialogFooterBar/.test(group)) problems.push('the group editor footer is not the decided footer');
if (/justify-end gap-2/.test(group)) problems.push('the group editor states its actions without the consequence');

const dict = JSON.parse(read('src/dictionaries/en.json'));
if (!dict.groups.saveConsequence) problems.push('the group editor has no consequence line');

/** Every dialog that still sets its own width, as debt: it may only fall. */
function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(full)) out.push(full);
  }
  return out;
}
const inline = [];
for (const file of walk(join(ROOT, 'src'))) {
  const rel = file.replace(ROOT + '/', '');
  if (rel === 'src/components/core/Dialog.tsx' || rel === 'src/components/ui/dialog.tsx') continue;
  if (!/<Dialog\b/.test(read(rel)) && !/<DialogContent\b/.test(read(rel))) continue;
  const source = read(rel);
  if (/className="[^"]*(sm:)?max-w-/.test(source)) inline.push(rel);
}

if (problems.length) {
  console.error('dialog: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 18 is the source.');
  process.exit(1);
}

// A ratchet, not a pass: the count of dialogs still sizing themselves may only fall.
const BASELINE = resolve(ROOT, 'scripts/dialog-width-baseline.json');
if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, JSON.stringify({ dialogs: [...inline].sort() }, null, 2) + '\n');
  console.log('dialog: baseline written with ' + inline.length + ' dialog(s) still sizing themselves');
  process.exit(0);
}
const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const risen = inline.filter((file) => !baseline.dialogs.includes(file));
if (risen.length > 0) {
  console.error('dialog: ' + risen.length + ' new dialog(s) set their own width: ' + risen.join(', '));
  console.error('Use width="confirm" or width="editor" on the shared Dialog.');
  process.exit(1);
}
const fell = baseline.dialogs.filter((file) => !inline.includes(file));
if (fell.length > 0) {
  console.error('dialog: ' + fell.length + ' dialog(s) left the baseline; lower it: ' + fell.join(', '));
  process.exit(1);
}
console.log('dialog: OK - two widths by job (448 / 672), one footer bar, and ' + inline.length + ' dialog(s) still sizing themselves (a ratchet that may only fall)');
