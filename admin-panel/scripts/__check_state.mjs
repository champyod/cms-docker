#!/usr/bin/env bun
/**
 * The state gate: topic 8 as a measurement, not a habit.
 *
 * WHY this exists: the panel's controls advertised state by moving and by growing their offset shadow,
 * while the decided vocabulary is an inversion: hover flips the fill to the ground with accent ink,
 * press flips it to ink, focus is a 3px accent ring at 2px offset, disabled is 45% opacity. A state
 * that moves is a second language for the same idea.
 *
 * Selected (2px accent outline) has no consumer yet: selection is topic 22's model. The gate checks it
 * the day a selected state exists, not before.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const button = read('src/components/ui/button.tsx');
for (const required of [
  'hover:bg-background',
  'hover:text-primary',
  'active:bg-foreground',
  'active:text-background',
  'focus-visible:outline-[var(--ring)]',
  'disabled:opacity-45',
]) {
  if (!button.includes(required)) problems.push('ui/button is missing ' + required);
}
for (const banned of ['hover:-translate', 'hover:shadow-[var(--stroke-shadow-hover)']) {
  if (button.includes(banned)) problems.push('ui/button still moves on hover: ' + banned);
}

const input = read('src/components/ui/input.tsx');
if (!input.includes('focus-visible:outline-[var(--ring)]')) {
  problems.push('ui/input focus ring is not the decided accent');
}
if (!input.includes('disabled:opacity-45')) problems.push('ui/input disabled opacity is not .45');

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith('.tsx') || full.endsWith('.ts')) out.push(full);
  }
  return out;
}

// The focus ring is one colour on every control, and disabled is one weight.
for (const file of walk(join(ROOT, 'src'))) {
  const path = relative(ROOT, file).replaceAll('\\', '/');
  const source = readFileSync(file, 'utf8');
  if (source.includes('outline-[var(--ink)]')) {
    problems.push(path + ' focuses with ink; topic 8 decided the accent ring');
  }
  if (source.includes('disabled:opacity-50')) {
    problems.push(path + ' disables at .50; topic 8 decided .45');
  }
}

if (problems.length) {
  console.error('state: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 8 is the source; change it first, then the state.');
  process.exit(1);
}

console.log('state: OK - hover inverts to ground with accent ink, press to ink, 3px accent focus ring, disabled .45');
