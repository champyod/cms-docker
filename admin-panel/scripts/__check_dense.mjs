#!/usr/bin/env bun
/**
 * The dense gate: topic 23f.
 *
 * WHY this exists: density bought height by deleting facts — a reference, a second name line — so a reader
 * who compacted the panel lost information they had before. The owner chose the two-line row on
 * 2026-12-01: compact density stacks a cell's two facts inside the row instead of dropping one.
 *
 * Usage: bun scripts/__check_dense.mjs
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const cell = read('src/components/core/TwoLineCell.tsx');
for (const required of ['data-two-line-cell', 'density:flex-col', 'min-w-0 truncate']) {
  if (!cell.includes(required)) problems.push('the two-line cell lost ' + required);
}
if (!/readonly secondary\?: ReactNode/.test(cell)) problems.push('the cell no longer accepts its second fact');

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(full)) out.push(full);
  }
  return out;
}

// No cell may delete a fact to buy density: hiding on the compact variant is the shape that was rejected.
for (const file of walk(join(ROOT, 'src/components'))) {
  const rel = file.replace(ROOT + '/', '');
  if (/density:hidden/.test(read(rel))) problems.push(rel + ' hides a fact when density is compact');
}

// The first consumer keeps its second fact through the shared cell.
const members = read('src/components/teams/TeamMembersTab.tsx');
if (!members.includes('<TwoLineCell')) problems.push('the members row no longer uses the shared cell');

if (problems.length) {
  console.error('dense: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 23f is the source.');
  process.exit(1);
}

console.log('dense: OK - compact density stacks a cell two facts instead of dropping one, and no cell hides a fact on the compact variant');
