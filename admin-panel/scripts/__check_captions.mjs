#!/usr/bin/env bun
/**
 * The caption gate: topic 17's "every list table carries a caption naming what it holds".
 *
 * WHY a ratchet and not a hard failure: the decision is recorded and 1 table has its caption; the other
 * 17 are per-page copy that does not exist yet in either language. The repository's rule is that such
 * debt is counted and may only fall, never rise, so scripts/caption-baseline.json names each table that
 * still owes one. A new table without a caption fails; a baseline entry that gains a caption fails until
 * it is removed from the list, so the debt cannot be quietly re-spent.
 *
 * Usage: bun scripts/__check_captions.mjs [--update]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const BASELINE_PATH = join(ROOT, 'scripts/caption-baseline.json');
const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
const problems = [];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith('.tsx')) out.push(full);
  }
  return out;
}

const tableFiles = walk(join(ROOT, 'src'))
  .map((file) => ({ path: relative(ROOT, file).replaceAll('\\', '/'), source: readFileSync(file, 'utf8') }))
  .filter((file) => file.source.includes('<ResponsiveTable'));

const covered = new Set();
const uncovered = new Set();
for (const file of tableFiles) {
  if (/caption=/.test(file.source)) covered.add(file.path);
  else uncovered.add(file.path);
}

for (const file of uncovered) {
  if (!(file in baseline.tables)) {
    problems.push(file + ' renders a list table with no caption; topic 17 requires one');
  }
}
for (const file of Object.keys(baseline.tables)) {
  if (!uncovered.has(file)) {
    problems.push(file + ' no longer owes a caption; remove it from the baseline so the debt cannot return');
  }
}

if (process.argv.includes('--update')) {
  const next = { tables: Object.fromEntries([...uncovered].sort().map((file) => [file, baseline.tables[file] ?? 'record the caption still owed'])) };
  await Bun.write(BASELINE_PATH, JSON.stringify(next, null, 2) + '\n');
  console.log('captions: baseline written with ' + uncovered.size + ' table(s) still owing a caption');
  process.exit(0);
}

if (problems.length) {
  console.error('captions: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 17 is the source; a caption names what the table holds.');
  process.exit(1);
}

console.log(
  'captions: OK - ' + covered.size + ' list table(s) carry a caption, ' + uncovered.size +
    ' still owe one in scripts/caption-baseline.json',
);
