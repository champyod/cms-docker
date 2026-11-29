#!/usr/bin/env bun
/**
 * The shape gate: topic 5 as a measurement, not a habit.
 *
 * WHY this exists: the panel kept 418 rounded utilities and three non-zero radius tokens after the
 * topic was decided, so a chip could be a pill and a card could be a slab at the same time. Topic 5
 * (2026-11-27) is one rule: every corner square, card, control, field and chip, so shape carries no
 * meaning and the edge is the only separator.
 *
 * Usage: bun scripts/__check_shape.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

// The token layer is the single source: every radius token is square.
const css = read('src/app/globals.css');
const radiusTokens = [...css.matchAll(/--radius(?:-[a-z]+)?:\s*([^;]+);/g)].map((match) => match[1].trim());
if (radiusTokens.length === 0) {
  problems.push('no --radius token found, so the shape has no single source');
}
for (const value of radiusTokens) {
  if (value !== '0px' && value !== '0') {
    problems.push('a radius token is not square: ' + value);
  }
}
for (const declaration of css.matchAll(/border-radius:\s*([^;]+);/g)) {
  const value = declaration[1].trim();
  if (!/^0(?:px)?$/.test(value)) {
    problems.push('globals.css declares a non-zero border-radius: ' + value);
  }
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith('.tsx') || full.endsWith('.ts')) out.push(full);
  }
  return out;
}

// A class token may say rounded-none and nothing else: shape is not a second channel.
const ROUNDED = /(?<=[\s"'\`])rounded(?:-[a-zA-Z0-9\[\]%.\/-]+)?(?=[\s"'\`])/g;
for (const file of walk(join(ROOT, 'src'))) {
  const source = readFileSync(file, 'utf8');
  for (const match of source.matchAll(ROUNDED)) {
    const token = match[0].trim();
    if (token !== 'rounded-none') {
      problems.push(relative(ROOT, file).replaceAll('\\', '/') + ' uses ' + token + '; topic 5 decided square');
      break;
    }
  }
}

if (problems.length) {
  console.error('shape: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 5 is the source; change it first, then the corner.');
  process.exit(1);
}

console.log(
  'shape: OK - ' + radiusTokens.length + ' radius token(s) at 0, every corner square, ' +
    'no rounded utility outside rounded-none',
);
