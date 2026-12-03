#!/usr/bin/env bun
/**
 * Label-class gate: a caption is written once, in the shared label class.
 *
 * WHY: the class that states a small bold uppercase caption with its muted ink exists as LABEL_CLASSES, and it was
 * retyped in eleven variants across twenty-eight files with different tracking and margins. A retyped caption is how
 * a design system drifts one letter-space at a time, and no contrast gate can see it because every copy is legible.
 * This is a ratchet: it counts the copies and may only fall.
 *
 * Usage: bun scripts/__check_label_class.mjs [--update]
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const BASELINE = resolve(ROOT, 'scripts', 'label-class-baseline.json');
const OWNER = 'src/components/core/fieldStyles.tsx';

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(entry)) out.push(full);
  }
  return out;
}

const LITERAL = /(["'`])((?:[^"'`\\]|\\.)*)\1/g;
const counts = {};
for (const file of walk(join(ROOT, 'src'))) {
  const rel = relative(ROOT, file).replaceAll('\\', '/');
  if (rel === OWNER) continue;
  const source = readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  let hits = 0;
  for (const match of source.matchAll(LITERAL)) {
    const value = match[2];
    const hasCaptionSize = /\btext-(?:xs|sm)\b/.test(value);
    const hasWeight = /\bfont-(?:bold|semibold)\b/.test(value);
    const hasUppercase = /\buppercase\b/.test(value);
    const hasMutedInk = /\btext-muted-foreground\b/.test(value);
    if (hasCaptionSize && hasWeight && hasUppercase && hasMutedInk) hits += 1;
  }
  if (hits > 0) counts[rel] = hits;
}

const total = Object.values(counts).reduce((a, b) => a + b, 0);
if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, JSON.stringify({ total, files: counts }, null, 2) + '\n');
  console.log('label class: baseline written with ' + total + ' retyped caption(s) in ' + Object.keys(counts).length + ' file(s)');
  process.exit(0);
}
const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const risen = Object.entries(counts).filter(([file, hits]) => hits > (baseline.files[file] ?? 0));
if (risen.length > 0) {
  console.error('label class: ' + risen.length + ' file(s) retype a caption; LABEL_CLASSES is the source: ' + risen.map(([file, hits]) => file + ' (' + hits + ')').join(', '));
  process.exit(1);
}
const saved = baseline.total - total;
if (saved > 0) {
  console.error('label class: ' + saved + ' caption(s) left the baseline; lower it with --update');
  process.exit(1);
}
console.log('label class: OK - ' + total + ' retyped caption(s) remain in ' + Object.keys(counts).length + ' file(s), and the only source is LABEL_CLASSES');