#!/usr/bin/env bun
/**
 * Record-numbers gate: the numbers the record prints are the numbers the gates hold.
 *
 * WHY: the record's prose has drifted three times — the status ratchet re-based from 178 to 158, the control heights
 * changed when the rule widened, and an audit found older figures still standing beside newer ones. A number in prose
 * has no gate under it unless one is written. The ledger block in DESIGN-SCAFFOLD is that contract: every row names a
 * gate and its count, and this gate compares each to the gate's own baseline file.
 *
 * Usage: bun scripts/__check_record_numbers.mjs
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const LEDGER = resolve(ROOT, 'DESIGN-SCAFFOLD.md');
const text = readFileSync(LEDGER, 'utf8');
const begin = text.indexOf('<!-- ratchet-ledger:begin -->');
const end = text.indexOf('<!-- ratchet-ledger:end -->');
if (begin === -1 || end === -1) {
  console.error('record numbers: the ratchet ledger is missing from DESIGN-SCAFFOLD.md');
  process.exit(1);
}
// The ledger also holds the record's own shape and the chain's size, so the three headline numbers of a handback
// have a gate under them as well.
const rows = text.slice(begin, end).split('\n').filter((line) => /^\| `(?:design:[a-z-]+|record:[a-z]+|chain:[a-z]+)` \|/.test(line));

// The record's own counts come from the gate that owns them, not from a second copy of its rule: a
// re-implemented counter disagreed by one row the first time this was written (2026-12-03).
const recordVerdict = execFileSync('bun', [resolve(ROOT, 'scripts', '__check_design_record.mjs')], { encoding: 'utf8' });
const decidedCount = Number(/\b(\d+) decided row/.exec(recordVerdict)?.[1]);
const queueCount = Number(/\b(\d+) open row/.exec(recordVerdict)?.[1]);
const manifest = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
const chainCount = [...manifest.scripts['design:constraints'].matchAll(/design:[a-z0-9-]+/g)].length - 1;
const baselineOf = {
  'design:status-colour': ['status-colour-baseline.json', (data) => data.total],
  'design:raw-controls': ['raw-controls-baseline.json', (data) => data.total],
  'design:label-class': ['label-class-baseline.json', (data) => data.total],
  'design:field-copy': ['field-copy-baseline.json', (data) => data.total],
  'design:copy-literal': ['copy-literal-baseline.json', (data) => data.total],
  'design:empty-row': ['empty-row-baseline.json', (data) => data.files.length],
  'design:dialog': ['dialog-width-baseline.json', (data) => data.dialogs.length],
  'design:feedback': ['feedback-strips-baseline.json', (data) => data.strips.length],
  'design:control-height': ['control-height-baseline.json', (data) => data.forty.length],
};
const special = {
  'record:decisions': () => decidedCount,
  'record:queue': () => queueCount,
  'chain:gates': () => chainCount,
};
const problems = [];
for (const row of rows) {
  const name = /`(design:[a-z-]+|record:[a-z]+|chain:[a-z]+)`/.exec(row)?.[1];
  const count = Number(/(?:\|\s*)(\d+)(?:\s*\|)/.exec(row.slice(row.indexOf(name)))?.[1]);
  if (name === undefined || Number.isNaN(count)) { problems.push('a ledger row cannot be read: ' + row.slice(0, 60)); continue; }
  if (special[name] !== undefined) {
    const actual = special[name]();
    if (actual !== count) problems.push(name + ' says ' + count + ' in the record and ' + actual + ' in the source');
    continue;
  }
  const entry = baselineOf[name];
  if (entry === undefined) continue;
  const data = JSON.parse(readFileSync(resolve(ROOT, 'scripts', entry[0]), 'utf8'));
  const actual = entry[1](data);
  if (actual !== count) problems.push(name + ' says ' + count + ' in the record and ' + actual + ' in its baseline');
}
const named = rows.map((row) => /`(design:[a-z-]+)`/.exec(row)?.[1]).filter(Boolean);
for (const gate of Object.keys(baselineOf)) {
  if (!named.includes(gate)) problems.push(gate + ' has a baseline but no ledger row');
}
if (problems.length > 0) {
  console.error('record numbers: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  process.exit(1);
}
console.log('record numbers: OK - ' + rows.length + ' ledger row(s) agree with the gates, the record and the chain they name');