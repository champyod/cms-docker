#!/usr/bin/env bun
/**
 * The narrow gate: topic 23g.
 *
 * WHY this exists: a narrow row was one card per column with its label, so a three-column list became a
 * three-line card whose labels the reader already knew. The owner chose one card with the name first and
 * the facts after it (2026-12-01).
 *
 * Usage: bun scripts/__check_narrow.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const table = read('src/components/core/ResponsiveTable.tsx');
for (const required of ['data-mobile-identity', 'data-mobile-facts', 'flex flex-wrap items-center gap-2']) {
  if (!table.includes(required)) problems.push('the narrow card lost ' + required);
}
if (/<MobileCardRow/.test(table)) problems.push('the narrow card labels every column again');
// Scoped to the narrow renderer: labelFor is legitimate in the desktop sortable header.
const mobileSection = table.slice(table.indexOf('function renderMobileCards'), table.indexOf('function renderDesktopHeader'));
if (mobileSection.includes('labelFor(')) problems.push('a label travels with a fact again');

const test = read('tests/responsive-table.test.tsx');
if (!/data-mobile-identity/.test(test) || !/data-mobile-facts/.test(test)) problems.push('no test holds the narrow shape');
if (!/hideOnMobile still removes/.test(test)) problems.push('the hideOnMobile rule is no longer asserted');

if (problems.length) {
  console.error('narrow: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 23g is the source.');
  process.exit(1);
}

console.log('narrow: OK - a narrow row is one card with the identity first and its facts after it, with no labels, and hideOnMobile still removes a column');
