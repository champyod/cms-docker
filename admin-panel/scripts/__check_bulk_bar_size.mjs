#!/usr/bin/env bun
/**
 * The selection bar's size and shape: topic 22a.
 *
 * WHY this exists: the bar stated its count as a plain sentence and sat at the row height, so a reader
 * could not tell a selection mode from a row label. The owner chose 44px with the count as a square chip
 * on the accent (2026-12-01).
 *
 * Usage: bun scripts/__check_bulk_bar_size.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const bar = read('src/components/core/BulkActionBar.tsx');
for (const required of ['data-bulk-bar', 'data-bulk-count', 'min-h-11', 'bg-primary', 'text-primary-foreground', 'min-w-6']) {
  if (!bar.includes(required)) problems.push('the bar lost ' + required);
}
if (/countLabel/.test(bar)) problems.push('the bar still interpolates a whole sentence instead of a chip and a noun');
if (!/readonly countNoun: string/.test(bar)) problems.push('the noun no longer arrives from the dictionary');
// Topic 22 is still in force: the bar stays opaque and sticky, because it covers scrolling rows.
if (!/sticky top-0/.test(bar)) problems.push('the bar is no longer sticky (topic 22)');
if (!/bg-background/.test(bar)) problems.push('the bar is no longer opaque (topic 22)');

// No caller may keep the old prop.
import { readdirSync, statSync } from 'node:fs';
function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(full)) out.push(full);
  }
  return out;
}
for (const file of walk(join(ROOT, 'src'))) {
  const rel = file.replace(ROOT + '/', '');
  if (rel === 'src/components/core/BulkActionBar.tsx') continue;
  if (/countLabel=/.test(read(rel))) problems.push(rel + ' still passes countLabel');
}

if (problems.length) {
  console.error('bulk bar: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 rows 22 and 22a are the source.');
  process.exit(1);
}

console.log('bulk bar: OK - the count as an accent chip with its noun, opaque and sticky, and no caller on the old prop; its HEIGHT is not 44px today because every Button size is 44 (queue row 30), and the gate no longer claims a number it cannot see');
