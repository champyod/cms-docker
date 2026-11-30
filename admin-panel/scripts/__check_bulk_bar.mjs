#!/usr/bin/env bun
/**
 * The bulk-bar gate: topic 22 as a measurement.
 *
 * WHY this exists: the selection bar was drawn inside the block with a 5% tint, so it scrolled away
 * exactly when the reader was acting on rows further down. The owner decided (2026-11-30) the bar sits
 * above the block at page level and stays held at the top while the rows scroll.
 *
 * Usage: bun scripts/__check_bulk_bar.mjs
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const bar = read('src/components/core/BulkActionBar.tsx');
if (!bar.includes('data-bulk-bar')) problems.push('the selection bar lost its marker');
if (!/sticky top-0/.test(bar)) problems.push('the selection bar is not held to the top');
if (!/z-20/.test(bar)) problems.push('the selection bar can be covered by the block it acts on');
if (/bg-primary\/5/.test(bar)) problems.push('the bar is translucent again; a sticky bar would print the rows through it');
if (!/bg-background/.test(bar)) problems.push('the sticky bar has no opaque ground');

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(full)) out.push(full);
  }
  return out;
}
const callSites = walk(join(ROOT, 'src'))
  .map((file) => file.replace(ROOT + '/', ''))
  .filter((rel) => /<BulkActionBar/.test(read(rel)));
if (callSites.length === 0) problems.push('nothing renders the selection bar any more');
for (const rel of callSites) {
  const source = read(rel);
  const before = source.indexOf('<BulkActionBar');
  const card = source.lastIndexOf('<CardBlock', before) !== -1 && source.lastIndexOf('<Card', before) > source.lastIndexOf('</Card', before);
  if (card) problems.push(rel + ' draws the bar inside a card; topic 22 puts it above the block at page level');
}

if (problems.length) {
  console.error('bulk bar: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 22 is the source.');
  process.exit(1);
}

console.log('bulk bar: OK - held to the top, opaque, and rendered above the block at page level in ' + callSites.length + ' list(s)');
