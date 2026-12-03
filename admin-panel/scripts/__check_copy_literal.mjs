#!/usr/bin/env bun
/**
 * Copy-literal gate: the same class string written twice in two places is a copy.
 *
 * WHY: the field surface and the caption each had one home and dozens of retyped copies, and each was found only
 * after a human-shaped inspection. The general form of that defect is measurable: a class literal of four or more
 * utilities that appears verbatim in two or more files is a copy, whatever family it belongs to. The count is a
 * ratchet — the copies that are a design choice (the caption's spacing, row 33) stay counted rather than rewritten.
 *
 * Usage: bun scripts/__check_copy_literal.mjs [--update]
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const BASELINE = resolve(ROOT, 'scripts', 'copy-literal-baseline.json');

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(entry)) out.push(full);
  }
  return out;
}

const LITERAL = /(['"`])((?:[^'"`\\]|\\.)*)\1/g;
const occurrences = new Map();
for (const file of walk(join(ROOT, 'src'))) {
  const rel = relative(ROOT, file).replaceAll('\\', '/');
  const source = readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const match of source.matchAll(LITERAL)) {
    const value = match[2];
    const tokens = value.trim().split(/\s+/);
    if (tokens.length < 4) continue;
    if (!tokens.some((token) => /^(text|bg|border|h|w|px|py|font|flex|grid|rounded)-/.test(token))) continue;
    if (!occurrences.has(value)) occurrences.set(value, new Set());
    occurrences.get(value).add(rel);
  }
}
const copies = [...occurrences].filter(([, files]) => files.size >= 2);
const total = copies.length;
const detail = Object.fromEntries(copies.map(([value, files]) => [value, [...files].sort()]));

if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, JSON.stringify({ total, literals: detail }, null, 2) + '\n');
  console.log('copy literal: baseline written with ' + total + ' class literal(s) repeated across files');
  process.exit(0);
}
const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const risen = copies.filter(([value]) => baseline.literals[value] === undefined);
if (risen.length > 0) {
  console.error('copy literal: ' + risen.length + ' class literal(s) are new copies:');
  for (const [value, files] of risen.slice(0, 5)) console.error('  - "' + value.slice(0, 80) + '" in ' + [...files].join(', '));
  process.exit(1);
}
const saved = baseline.total - total;
if (saved > 0) {
  console.error('copy literal: ' + saved + ' copy(ies) left the baseline; lower it with --update');
  process.exit(1);
}
console.log('copy literal: OK - ' + total + ' class literal(s) remain shared across files, and the count may only fall');