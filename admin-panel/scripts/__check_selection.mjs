#!/usr/bin/env bun
/**
 * The selection gate: topic 8's decided mark, now that topic 22 gave it a consumer.
 *
 * WHY this exists: a checked row was marked with a ring and a tint, or with a /`bg-primary/10` fill in
 * one list, while the row under the keyboard cursor used the same classes. The owner decided a
 * selection reads as a 2px accent outline inset by 2px (topic 8, 2026-11-27), and a cursor is not a
 * selection, so the two marks are measured apart.
 *
 * Usage: bun scripts/__check_selection.mjs
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const rows = read('src/hooks/shortcut-rows.ts');
if (!/export const ROW_CHECKED_CLASSES = \['outline-2', '-outline-offset-2', 'outline-\[var\(--primary\)\]'\]/.test(rows)) {
  problems.push('the checked-row mark is not the decided 2px accent outline');
}
if (!/export const ROW_CURSOR_CLASSES/.test(rows)) problems.push('the cursor mark is gone; a cursor is not a selection');
if (/ROW_SELECTED_CLASSES/.test(rows)) problems.push('the two marks are one constant again');

/** Every list that marks a checked row must use the constant, not a tint or a ring of its own. */
function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(full)) out.push(full);
  }
  return out;
}
// Scoped to the surfaces that render table rows: a chip that happens to be called "selected" is a
// different control, and a card list outside a table keeps its own mark until its page comes up.
const TABLE_SURFACES = new RegExp("from '@/components/core/(ResponsiveTable|SelectionColumn)'");
/** A card list outside a table also marks checked rows, and topic 8 applies to it the same way. */
const CARD_SURFACES = new RegExp("from '@/components/core/(StatusPill|MobileCard)'");
for (const file of walk(join(ROOT, 'src'))) {
  const rel = file.replace(ROOT + '/', '');
  if (rel === 'src/hooks/shortcut-rows.ts') continue;
  const source = read(rel);
  if (!TABLE_SURFACES.test(source) && !CARD_SURFACES.test(source)) continue;
  if (source.includes('ROW_CHECKED_CLASSES')) continue;
  // Any list that marks a selected row with a fill, a ring or a border of its own is the defect.
  const marksOwnSelection = /selected(Id|Ids|Row|Rows|Indices)?[^;]{0,80}\?[^;]{0,80}(bg-|ring-|border-)/i.test(source)
    || /isSelected[^;]{0,80}\?[^;]{0,80}(bg-|ring-|border-)/i.test(source);
  if (marksOwnSelection) problems.push(rel + ' marks a checked row itself instead of using ROW_CHECKED_CLASSES');
}

if (problems.length) {
  console.error('selection: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 rows 8 and 22 are the source.');
  process.exit(1);
}

console.log('selection: OK - a checked row carries the 2px accent outline, the cursor keeps its own mark, and no list tints a checked row');
