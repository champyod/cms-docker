#!/usr/bin/env bun
/**
 * Field-copy gate: the shared field surface is written once.
 *
 * WHY: six files carried a copy of the field surface that was behind the decided one — no disabled state, no
 * aria-invalid — so a field the reader cannot edit looked editable. They are migrated, and every copy still sitting
 * in an inline className is the same defect waiting for a later edit. The count is a ratchet: it may only fall.
 *
 * Usage: bun scripts/__check_field_copy.mjs [--update]
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const BASELINE = resolve(ROOT, 'scripts', 'field-copy-baseline.json');
const OWNER = 'src/components/core/fieldStyles.tsx';

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

const SURFACE = /w-full rounded-none border border-input/;
const counts = {};
for (const file of walk(join(ROOT, 'src'))) {
  const rel = relative(ROOT, file).replaceAll('\\', '/');
  if (rel === OWNER) continue;
  const source = readFileSync(file, 'utf8');
  const hits = (source.match(SURFACE) ?? []).length;
  if (hits > 0) counts[rel] = hits;
}

const total = Object.values(counts).reduce((a, b) => a + b, 0);
if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, JSON.stringify({ total, files: counts }, null, 2) + '\n');
  console.log('field copy: baseline written with ' + total + ' retyped surface(s) in ' + Object.keys(counts).length + ' file(s)');
  process.exit(0);
}
const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const risen = Object.entries(counts).filter(([file, hits]) => hits > (baseline.files[file] ?? 0));
if (risen.length > 0) {
  console.error('field copy: ' + risen.length + ' file(s) retype the field surface; fieldClasses() is the source: ' + risen.map(([file, hits]) => file + ' (' + hits + ')').join(', '));
  process.exit(1);
}
const saved = baseline.total - total;
if (saved > 0) {
  console.error('field copy: ' + saved + ' retyped surface(s) left the baseline; lower it with --update');
  process.exit(1);
}
console.log('field copy: OK - ' + total + ' retyped surface(s) remain in ' + Object.keys(counts).length + ' file(s), and the only source is fieldClasses()');