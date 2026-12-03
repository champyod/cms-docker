#!/usr/bin/env bun
/**
 * The stale gate: topics 23e and 23e-strip as a measurement.
 *
 * WHY this exists: every surface that read on mount could go stale, and each one grew its own alert band —
 * four of them, each a sentence with no way to read again. The owner put the age in a strip above the rows
 * and drew that strip as a ticket stub (2026-12-01).
 *
 * Usage: bun scripts/__check_stale.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const strip = read('src/components/core/StaleStrip.tsx');
for (const required of ['data-stale-strip', 'border-dashed', 'tracking-[0.18em]', 'onRefresh', 'readonly note: string']) {
  if (!strip.includes(required)) problems.push('the strip lost ' + required);
}
if (/role="alert"/.test(strip)) problems.push('staleness claims an alert; it is not a failure');
if (!/refreshLabel/.test(strip)) problems.push('the refresh label is no longer the caller\'s');
if (!/<button[^>]*onClick=\{onRefresh\}/.test(strip)) problems.push('the refresh is not a control any more');
// A disabled control carries the same onClick text and cannot be used: the first version read the text, not
// the element. An independent audit put disabled on it and the gate stayed green (2026-12-03).
if (/<button[^>]*disabled[^>]*onClick=\{onRefresh\}/.test(strip) || /<button[^>]*onClick=\{onRefresh\}[^>]*disabled/.test(strip)) {
  problems.push('the refresh control is disabled, so the tear-off does nothing');
}

const test = read('tests/stale-strip.test.tsx');
if (!/border-dashed/.test(test)) problems.push('no test holds the perforation');

if (problems.length) {
  console.error('stale: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 rows 23e and 23e-strip are the source.');
  process.exit(1);
}

console.log('stale: OK - the age sits on a stub, a perforation divides it from the note, the refresh is the tear-off, and staleness never claims an alert');
