#!/usr/bin/env bun
/**
 * The empty-state gate: topic 23a's layout as a measurement.
 *
 * WHY this exists: an empty list used to replace its whole table with a centred surface, which erased
 * the column context the reader needs to know what a row will hold. The owner decided (2026-11-30) that
 * an empty block keeps its table: header stays, emptiness is stated in the table's own first row.
 * The words in that row belong to the copy track and are deliberately not measured here.
 *
 * Usage: bun scripts/__check_empty_state.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const table = read('src/components/core/ResponsiveTable.tsx');
const emptyBranch = table.slice(table.indexOf('if (rows.length === 0)'), table.indexOf('// Why: delegate to Table'));
if (!/renderDesktopHeader/.test(emptyBranch)) problems.push('the empty table does not render its header');
if (!/TableBody/.test(emptyBranch)) problems.push('the empty table has no body row');
if (!/colSpan=\{span\}/.test(emptyBranch)) problems.push('the empty row does not span the columns');
if (/return <>\{emptyState/.test(table)) problems.push('the empty state replaced the table again');

if (problems.length) {
  console.error('empty state: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 23a is the source; the words are row 23a-copy.');
  process.exit(1);
}

console.log('empty state: OK - an empty block keeps its header and states the emptiness in its own first row; the words are the copy track');
