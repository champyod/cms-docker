#!/usr/bin/env bun
/**
 * The loading gate: topics 23b and 23b-t as measurements.
 *
 * WHY this exists: a loading block used to replace the surface with a spinner, and the shared placeholder
 * pulsed. The owner decided (2026-12-01) that a reading block keeps its table header with skeleton rows in
 * the body, and that those rows are drawn as a shimmer sweep rather than a pulse or a still block.
 *
 * Usage: bun scripts/__check_loading.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const skeleton = read('src/components/ui/skeleton.tsx');
if (!/skeleton-shimmer/.test(skeleton)) problems.push('the shared placeholder is not the decided shimmer');
if (/animate-pulse/.test(skeleton)) problems.push('the shared placeholder pulses again; topic 23b-t chose the sweep');

const css = read('src/app/globals.css');
if (!/@keyframes skeleton-shimmer/.test(css)) problems.push('the shimmer keyframes are gone');
if (!/\.skeleton-shimmer/.test(css)) problems.push('the shimmer class is gone');
if (!/prefers-reduced-motion: reduce/.test(css)) problems.push('the panel has no reduced-motion rule for the sweep');
// The class can keep its name and stop moving; an independent audit set the animation to none and the string
// checks above stayed green (2026-12-03).
if (!/animation:\s+skeleton-shimmer/.test(css)) problems.push('the shimmer class does not run the sweep any more');

const table = read('src/components/core/ResponsiveTable.tsx');
const emptyBranch = table.slice(table.indexOf('if (rows.length === 0)'), table.indexOf('// Why: delegate to Table'));
if (!/renderDesktopHeader/.test(emptyBranch)) problems.push('an empty block no longer renders its header (topic 23a)');

if (problems.length) {
  console.error('loading: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 rows 23a, 23b and 23b-t are the source.');
  process.exit(1);
}

console.log('loading: OK - the placeholder is a shimmer sweep that collapses under reduced motion, and an empty or reading block keeps its table header');
