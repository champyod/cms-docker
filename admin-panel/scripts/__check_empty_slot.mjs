#!/usr/bin/env bun
/**
 * The empty-slot gate: an empty table row goes through the shared surface.
 *
 * WHY this exists: after 23a-copy made every empty state state the absence and stop, four tables still
 * passed a hand-written paragraph or div in the same slot — a per-page copy of the shared component, with
 * its own padding, its own muted colour and its own full stop. The words were right; the component was
 * not shared, which is the thing that lets them drift apart again.
 *
 * Usage: bun scripts/__check_empty_slot.mjs
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.next') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/[.]tsx$/.test(full)) out.push(full);
  }
  return out;
}

for (const file of walk(join(ROOT, 'src'))) {
  const rel = file.replace(ROOT + '/', '');
  const source = read(rel).replace(/\n/g, ' ');
  // A table's empty slot must hold the shared component, not a paragraph or a div of its own.
  const handRolled = /emptyState=\{<(p|div)[^}]*\}/.test(source);
  if (handRolled) problems.push(rel + ' passes a hand-written element as its empty state');
}

const shared = read('src/components/core/EmptyState.tsx');
if (!/export function EmptyState/.test(shared)) problems.push('the shared empty surface is gone');

if (problems.length) {
  console.error('empty slot: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 23a-copy is the source for the words; this gate is about the component.');
  process.exit(1);
}

console.log('empty slot: OK - every table states its emptiness through the shared surface, and no page writes its own empty row');
